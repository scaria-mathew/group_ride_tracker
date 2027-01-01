import mongoose from 'mongoose';
import { LocationPoint } from '../models/LocationPoint.js';
import { User } from '../models/User.js';
import { GroupMember } from '../models/GroupMember.js';
import { Ride } from '../models/Ride.js';
import { Alert } from '../models/Alert.js';
import { recordLocation, startAlertTimer, markMemberIdle } from '../services/alertEngine.js';
import { registerSosHandlers } from './sosHandler.js';
import { registerMessageHandlers } from './messageHandler.js';

/**
 * In-memory cache of last-known positions per roomId -> Map<userId, locationPayload>.
 * Used to seed the live map immediately when a member joins or reloads.
 */
const lastKnownByRoom = new Map();

/**
 * Remove a user from the room's last-known cache (e.g., when removed or left).
 */
export function removeFromRoomCache(groupId, userId) {
  lastKnownByRoom.get(groupId)?.delete(userId);
}

/**
 * Simple per-user rate limiter for location:update (min 1500ms between updates).
 */
const lastUpdateByUser = new Map();
const MIN_UPDATE_INTERVAL_MS = 1500;

/**
 * Socket.IO handler for real-time location tracking and room management.
 * BCA Project Viva Note: We use Socket.IO rooms to isolate location broadcasts
 * so members only receive location data for their own group/ride.
 */
export function registerLocationHandlers(io) {
  // Start the server-side alert evaluation timer (every 5s)
  startAlertTimer(io);

  io.on('connection', (socket) => {
    console.log(`[Socket] Client connected: ${socket.id}`);

    // Resolve auth token in a promise so socket event listeners are registered synchronously
    const token = socket.handshake.auth?.token;
    const authPromise = (token && typeof token === 'string')
      ? User.findOne({ token })
          .then((user) => {
            if (user) {
              socket.data.authUserId = user._id.toString();
              socket.data.displayName = user.displayName;
              socket.data.vehicleType = user.vehicleType;
              socket.data.avatarUrl = user.avatarUrl || null;
              socket.join(`user:${user._id.toString()}`);
            }
          })
          .catch((err) => {
            console.error('[Socket] Auth lookup error:', err.message);
          })
      : Promise.resolve();

    // Register SOS and Message handlers for this socket
    registerSosHandlers(io, socket, lastKnownByRoom);
    registerMessageHandlers(io, socket, lastKnownByRoom);

    // Join a tracking room (groupId or prototype-room)
    socket.on('room:join', async (data) => {
      await authPromise;
      const { roomId = 'prototype-room', userId, displayName = 'Anonymous', vehicleType = 'bike' } = data || {};
      const resolvedUserId = socket.data.authUserId || userId || socket.id;

      // If roomId is a MongoDB ObjectId (a real group), verify approved membership
      if (mongoose.Types.ObjectId.isValid(roomId)) {
        if (!socket.data.authUserId) {
          socket.emit('room:error', { error: 'Authentication required to join group room' });
          return;
        }
        const membership = await GroupMember.findOne({
          groupId: roomId,
          userId: socket.data.authUserId,
          status: 'approved'
        });
        if (!membership) {
          socket.emit('room:error', { error: 'You are not an approved member of this group' });
          return;
        }
        socket.data.isGroupRoom = true;
      } else {
        socket.data.isGroupRoom = false;
      }

      socket.join(roomId);
      socket.data.roomId = roomId;
      socket.data.userId = resolvedUserId;
      socket.data.displayName = socket.data.displayName || displayName;
      socket.data.vehicleType = socket.data.vehicleType ?? vehicleType;

      console.log(`[Socket] ${socket.data.displayName} (${socket.id}) joined room: ${roomId}`);

      // Notify others in the room
      socket.to(roomId).emit('member:joined', {
        userId: socket.data.userId,
        displayName: socket.data.displayName,
        vehicleType: socket.data.vehicleType,
        joinedAt: new Date().toISOString()
      });

      // Seed last-known member positions so the joining member sees everyone on the map immediately
      const cachedPositions = lastKnownByRoom.get(roomId);
      if (cachedPositions && cachedPositions.size > 0) {
        for (const payload of cachedPositions.values()) {
          socket.emit('location:update', payload);
        }
      } else if (socket.data.isGroupRoom) {
        // Fallback: check DB for latest points in any active ride for this group
        try {
          const activeRide = await Ride.findOne({ groupId: roomId, status: 'active' });
          if (activeRide) {
            const approved = await GroupMember.find({ groupId: roomId, status: 'approved' })
              .populate('userId', 'displayName vehicleType');

            for (const m of approved) {
              if (!m.userId) continue;
              const latest = await LocationPoint.findOne({
                rideId: activeRide._id,
                userId: m.userId._id
              }).sort({ receivedAt: -1 });

              if (latest) {
                socket.emit('location:update', {
                  userId: m.userId._id.toString(),
                  displayName: m.userId.displayName,
                  vehicleType: m.userId.vehicleType || 'bike',
                  lat: latest.lat,
                  lng: latest.lng,
                  accuracy: latest.accuracy,
                  speed: latest.speed,
                  heading: latest.heading,
                  sentAt: latest.recordedAt.toISOString(),
                  receivedAt: latest.receivedAt.toISOString()
                });
              }
            }
            // Seed any active SOS alerts for this active ride
            const activeSosAlerts = await Alert.find({
              rideId: activeRide._id,
              type: 'sos',
              status: 'active'
            });
            for (const sos of activeSosAlerts) {
              socket.emit('sos:new', {
                alertId: sos._id.toString(),
                groupId: roomId,
                rideId: activeRide._id.toString(),
                userId: sos.userId.toString(),
                displayName: sos.details?.displayName || 'Rider',
                lat: sos.details?.lat ?? null,
                lng: sos.details?.lng ?? null,
                acknowledgedBy: sos.details?.acknowledgedBy || [],
                createdAt: sos.createdAt
              });
            }

            // Seed active ride destination if set
            if (activeRide.destination) {
              socket.emit('destination:set', {
                groupId: roomId,
                rideId: activeRide._id.toString(),
                destination: activeRide.destination
              });
            }
          }
        } catch (err) {
          console.error('[Socket] Error seeding last-known positions:', err.message);
        }
      }
    });

    // Handle incoming real-time location update
    socket.on('location:update', async (data) => {
      try {
        const { lat, lng, accuracy, speed, heading, sentAt, rideId } = data || {};

        // Validation: lat and lng must be valid finite numbers
        if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
          return;
        }

        const roomId = socket.data.roomId || 'prototype-room';
        const userId = socket.data.userId || socket.id;

        // Rate-limit location updates per user
        const now = Date.now();
        const lastTime = lastUpdateByUser.get(userId) || 0;
        if (now - lastTime < MIN_UPDATE_INTERVAL_MS) {
          return;
        }
        lastUpdateByUser.set(userId, now);

        // For real group rooms, verify user is approved and ride is active
        let resolvedRideId = rideId;
        if (socket.data.isGroupRoom) {
          if (!socket.data.authUserId) return;
          const membership = await GroupMember.findOne({
            groupId: roomId,
            userId: socket.data.authUserId,
            status: 'approved'
          });
          if (!membership) return;

          const activeRide = await Ride.findOne({ groupId: roomId, status: 'active' });
          if (!activeRide) return;
          resolvedRideId = activeRide._id.toString();
        }

        const receivedAt = new Date().toISOString();

        const locationPayload = {
          userId,
          displayName: socket.data.displayName || 'Rider',
          vehicleType: socket.data.vehicleType || 'bike',
          avatarUrl: socket.data.avatarUrl || null,
          lat,
          lng,
          accuracy: accuracy ?? null,
          speed: speed ?? null,
          heading: heading ?? null,
          isIdle: false,
          sentAt: sentAt || receivedAt,
          receivedAt
        };

        // Cache last-known position for this room
        if (!lastKnownByRoom.has(roomId)) {
          lastKnownByRoom.set(roomId, new Map());
        }
        lastKnownByRoom.get(roomId).set(userId, locationPayload);

        // Broadcast to all clients in the room
        io.to(roomId).emit('location:update', locationPayload);

        // Feed into alerts engine if this is an active group ride
        if (socket.data.isGroupRoom && resolvedRideId) {
          recordLocation({
            groupId: roomId,
            rideId: resolvedRideId,
            userId,
            displayName: locationPayload.displayName,
            lat,
            lng,
            speed,
            receivedAt
          });
        }

        // If active rideId is available, persist to MongoDB
        if (resolvedRideId && mongoose.Types.ObjectId.isValid(resolvedRideId) && mongoose.Types.ObjectId.isValid(userId)) {
          try {
            await LocationPoint.create({
              rideId: resolvedRideId,
              userId,
              lat,
              lng,
              accuracy,
              speed,
              heading,
              recordedAt: sentAt ? new Date(sentAt) : new Date(),
              receivedAt: new Date(receivedAt)
            });
          } catch (dbErr) {
            console.error('[Socket] Failed to save location point:', dbErr.message);
          }
        }
      } catch (err) {
        console.error('[Socket] Error processing location:update:', err.message);
      }
    });

    // Handle deliberate stop-sharing ("Idle" state, distinct from signal loss / "Stale")
    socket.on('location:stop', async () => {
      const roomId = socket.data.roomId;
      const userId = socket.data.userId;
      if (!roomId || !userId) return;

      if (socket.data.isGroupRoom) {
        await markMemberIdle(roomId, userId, io);
      }

      const cached = lastKnownByRoom.get(roomId)?.get(userId);
      if (cached) {
        cached.isIdle = true;
        cached.speed = 0;
      }

      io.to(roomId).emit('member:idle', {
        groupId: roomId,
        userId,
        displayName: socket.data.displayName || 'Rider'
      });
    });

    // Handle client disconnect
    socket.on('disconnect', (reason) => {
      const roomId = socket.data.roomId;
      const userId = socket.data.userId || socket.id;
      const displayName = socket.data.displayName || 'Member';

      if (roomId) {
        socket.to(roomId).emit('member:left', {
          userId,
          displayName,
          leftAt: new Date().toISOString()
        });
      }
      console.log(`[Socket] Client disconnected: ${socket.id} (${reason})`);
    });
  });
}
