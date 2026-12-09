import mongoose from 'mongoose';
import { Alert } from '../models/Alert.js';
import { GroupMember } from '../models/GroupMember.js';
import { LocationPoint } from '../models/LocationPoint.js';
import { Ride } from '../models/Ride.js';
import { assertSosResolver } from '../services/permissions.js';

/**
 * Socket.IO handler for SOS alerts during an active ride.
 *
 * Rules (PROJECT_BRIEF.md §7 & §9):
 * - SOS works only during an active ride and only for approved group members.
 * - Alerts the group only (never implies contacting emergency services).
 * - Only the SOS sender or the group leader can resolve/cancel an SOS (enforced on server).
 */
const lastSosTriggerByUser = new Map();
const SOS_RATE_LIMIT_MS = 5000;

export function registerSosHandlers(io, socket, lastKnownByRoom) {
  // Trigger a new SOS alert
  socket.on('sos:trigger', async (data) => {
    try {
      const roomId = socket.data.roomId;
      const userId = socket.data.authUserId;

      if (!socket.data.isGroupRoom || !roomId || !userId) {
        socket.emit('sos:error', { error: 'SOS is only available inside an active group ride' });
        return;
      }

      const membership = await GroupMember.findOne({
        groupId: roomId,
        userId,
        status: 'approved'
      });
      if (!membership) {
        socket.emit('sos:error', { error: 'You must be an approved member to send SOS' });
        return;
      }

      const activeRide = await Ride.findOne({ groupId: roomId, status: 'active' });
      if (!activeRide) {
        socket.emit('sos:error', { error: 'SOS only works while a ride is active' });
        return;
      }

      // Rate-limit valid sos:trigger calls per user (max once every 5s)
      const now = Date.now();
      const lastTrigger = lastSosTriggerByUser.get(userId) || 0;
      if (now - lastTrigger < SOS_RATE_LIMIT_MS) {
        socket.emit('sos:error', { error: 'Please wait a moment before sending another SOS' });
        return;
      }
      lastSosTriggerByUser.set(userId, now);

      // Reuse existing active SOS from the same user in this ride if one exists
      const existing = await Alert.findOne({
        rideId: activeRide._id,
        userId,
        type: 'sos',
        status: 'active'
      });

      if (existing) {
        // Do NOT re-broadcast sos:new to the whole room; only sync the requesting socket
        socket.emit('sos:new', {
          alertId: existing._id.toString(),
          groupId: roomId,
          rideId: activeRide._id.toString(),
          userId,
          displayName: existing.details?.displayName || socket.data.displayName || 'Rider',
          lat: existing.details?.lat ?? null,
          lng: existing.details?.lng ?? null,
          acknowledgedBy: existing.details?.acknowledgedBy || [],
          createdAt: existing.createdAt
        });
        return;
      }

      // Resolve last-known location from memory cache, DB, or client payload
      const cached = lastKnownByRoom.get(roomId)?.get(userId);
      let lat = cached?.lat ?? (typeof data?.lat === 'number' ? data.lat : null);
      let lng = cached?.lng ?? (typeof data?.lng === 'number' ? data.lng : null);

      if (lat === null || lng === null) {
        const latestPoint = await LocationPoint.findOne({
          rideId: activeRide._id,
          userId
        }).sort({ receivedAt: -1 });
        if (latestPoint) {
          lat = latestPoint.lat;
          lng = latestPoint.lng;
        }
      }

      const displayName = socket.data.displayName || 'Rider';
      const alertDoc = await Alert.create({
        rideId: activeRide._id,
        userId,
        type: 'sos',
        details: {
          displayName,
          lat,
          lng,
          acknowledgedBy: []
        },
        status: 'active'
      });

      console.log(`[SOS] Triggered by ${displayName} in group ${roomId}`);

      io.to(roomId).emit('sos:new', {
        alertId: alertDoc._id.toString(),
        groupId: roomId,
        rideId: activeRide._id.toString(),
        userId,
        displayName,
        lat,
        lng,
        acknowledgedBy: [],
        createdAt: alertDoc.createdAt
      });
    } catch (err) {
      console.error('[SOS] Error triggering SOS:', err.message);
      socket.emit('sos:error', { error: 'Failed to send SOS alert' });
    }
  });

  // Acknowledge an SOS ("I'm coming")
  socket.on('sos:ack', async (data) => {
    try {
      const { alertId } = data || {};
      const roomId = socket.data.roomId;
      const userId = socket.data.authUserId;

      if (!socket.data.isGroupRoom || !roomId || !userId || !mongoose.Types.ObjectId.isValid(alertId)) {
        return;
      }

      const membership = await GroupMember.findOne({
        groupId: roomId,
        userId,
        status: 'approved'
      });
      if (!membership) return;

      const alertDoc = await Alert.findOne({ _id: alertId, type: 'sos', status: 'active' });
      if (!alertDoc) return;

      const acknowledgedBy = Array.isArray(alertDoc.details?.acknowledgedBy)
        ? [...alertDoc.details.acknowledgedBy]
        : [];

      if (!acknowledgedBy.some((a) => a.userId === userId)) {
        acknowledgedBy.push({
          userId,
          displayName: socket.data.displayName || 'Rider',
          ackedAt: new Date().toISOString()
        });
        alertDoc.details = { ...alertDoc.details, acknowledgedBy };
        alertDoc.markModified('details');
        await alertDoc.save();
      }

      io.to(roomId).emit('sos:acked', {
        alertId: alertDoc._id.toString(),
        groupId: roomId,
        acknowledgedBy
      });
    } catch (err) {
      console.error('[SOS] Error acknowledging SOS:', err.message);
    }
  });

  // Resolve or cancel an SOS (SERVER-ENFORCED: only sender or group leader)
  socket.on('sos:resolve', async (data) => {
    try {
      const { alertId } = data || {};
      const roomId = socket.data.roomId;
      const userId = socket.data.authUserId;

      if (!socket.data.isGroupRoom || !roomId || !userId || !mongoose.Types.ObjectId.isValid(alertId)) {
        socket.emit('sos:error', { error: 'Invalid SOS resolve request' });
        return;
      }

      const alertDoc = await Alert.findOne({ _id: alertId, type: 'sos' });
      if (!alertDoc) {
        socket.emit('sos:error', { error: 'SOS alert not found' });
        return;
      }

      // Server-side permission check via services/permissions.js
      let resolutionInfo;
      try {
        resolutionInfo = await assertSosResolver(roomId, alertDoc, userId);
      } catch (permErr) {
        socket.emit('sos:error', { error: permErr.message });
        return;
      }

      alertDoc.status = 'resolved';
      alertDoc.details = {
        ...alertDoc.details,
        resolution: resolutionInfo.resolution,
        resolvedBy: userId,
        resolvedAt: new Date().toISOString()
      };
      alertDoc.markModified('details');
      await alertDoc.save();

      console.log(`[SOS] ${resolutionInfo.resolution} (${alertId}) by ${socket.data.displayName || userId}`);

      io.to(roomId).emit('sos:resolved', {
        alertId: alertDoc._id.toString(),
        groupId: roomId,
        resolution: resolutionInfo.resolution,
        resolvedBy: userId
      });
    } catch (err) {
      console.error('[SOS] Error resolving SOS:', err.message);
      socket.emit('sos:error', { error: 'Failed to resolve SOS' });
    }
  });
}
