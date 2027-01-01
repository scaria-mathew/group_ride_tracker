import { Router } from 'express';
import mongoose from 'mongoose';
import { Ride } from '../models/Ride.js';
import { LocationPoint } from '../models/LocationPoint.js';
import { Message } from '../models/Message.js';
import { Alert } from '../models/Alert.js';
import { auth } from '../middleware/auth.js';
import { sanitizeBody } from '../middleware/validate.js';
import { assertLeader, assertApprovedMember, assertRideLeader } from '../services/permissions.js';
import { clearGroupState } from '../services/alertEngine.js';
import { computeRideBreakdown } from '../services/rideStats.js';

const router = Router();

/**
 * POST /api/groups/:id/rides/start — Leader starts an active ride for the group.
 */
router.post('/groups/:id/rides/start', auth, async (req, res) => {
  try {
    const { id: groupId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(groupId)) {
      return res.status(400).json({ error: 'Invalid group ID' });
    }

    // Server-side permission check: only leader can start a ride
    await assertLeader(groupId, req.user._id);

    // Return existing active ride if one is already running
    let ride = await Ride.findOne({ groupId, status: 'active' });
    if (ride) {
      return res.json({
        ride: {
          _id: ride._id,
          groupId: ride.groupId,
          status: ride.status,
          startedAt: ride.startedAt
        }
      });
    }

    ride = await Ride.create({
      groupId,
      status: 'active',
      startedAt: new Date()
    });

    console.log(`[Rides] Ride ${ride._id} started for group ${groupId} by ${req.user.displayName}`);

    const io = req.app.get('io');
    if (io) {
      io.to(groupId).emit('ride:started', {
        groupId,
        rideId: ride._id.toString(),
        startedAt: ride.startedAt
      });
    }

    res.status(201).json({
      ride: {
        _id: ride._id,
        groupId: ride.groupId,
        status: ride.status,
        startedAt: ride.startedAt
      }
    });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * POST /api/rides/:id/end — Leader ends an active ride.
 */
router.post('/rides/:id/end', auth, async (req, res) => {
  try {
    const { id: rideId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    const ride = await Ride.findById(rideId);
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found' });
    }

    // Server-side permission check: only the group's leader can end the ride
    await assertLeader(ride.groupId.toString(), req.user._id);

    if (ride.status === 'ended') {
      return res.json({
        ride: {
          _id: ride._id,
          groupId: ride.groupId,
          status: ride.status,
          startedAt: ride.startedAt,
          endedAt: ride.endedAt
        }
      });
    }

    ride.status = 'ended';
    ride.endedAt = new Date();
    await ride.save();

    // Clear in-memory alert state for this group
    clearGroupState(ride.groupId.toString());

    console.log(`[Rides] Ride ${ride._id} ended by ${req.user.displayName}`);

    const io = req.app.get('io');
    if (io) {
      io.to(ride.groupId.toString()).emit('ride:ended', {
        groupId: ride.groupId.toString(),
        rideId: ride._id.toString(),
        endedAt: ride.endedAt
      });
    }

    res.json({
      ride: {
        _id: ride._id,
        groupId: ride.groupId,
        status: ride.status,
        startedAt: ride.startedAt,
        endedAt: ride.endedAt
      }
    });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * GET /api/groups/:id/rides — List rides for a group (newest first).
 * Approved members only. Includes summary distance, duration, member count, and stops.
 */
router.get('/groups/:id/rides', auth, async (req, res) => {
  try {
    const { id: groupId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(groupId)) {
      return res.status(400).json({ error: 'Invalid group ID' });
    }

    await assertApprovedMember(groupId, req.user._id);

    const rides = await Ride.find({ groupId }).sort({ startedAt: -1 });
    const summaries = [];

    for (const ride of rides) {
      const points = await LocationPoint.find({ rideId: ride._id })
        .sort({ recordedAt: 1 })
        .populate('userId', 'displayName vehicleType');

      const breakdown = computeRideBreakdown(points);
      const endMs = ride.endedAt ? new Date(ride.endedAt).getTime() : Date.now();
      const durationSeconds = Math.max(0, Math.round((endMs - new Date(ride.startedAt).getTime()) / 1000));

      summaries.push({
        _id: ride._id,
        groupId: ride.groupId,
        status: ride.status,
        startedAt: ride.startedAt,
        endedAt: ride.endedAt,
        durationSeconds,
        memberCount: breakdown.memberCount,
        distanceMeters: breakdown.distanceMeters,
        stopCount: breakdown.stopCount
      });
    }

    res.json({ rides: summaries });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * GET /api/rides/:id/points — Saved route points ordered by recordedAt.
 * Optional query param: ?userId=<ObjectId>
 * Approved members of that ride's group only.
 */
router.get('/rides/:id/points', auth, async (req, res) => {
  try {
    const { id: rideId } = req.params;
    const { userId: filterUserId } = req.query;

    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    if (filterUserId !== undefined) {
      if (typeof filterUserId !== 'string' || !mongoose.Types.ObjectId.isValid(filterUserId)) {
        return res.status(400).json({ error: 'Invalid userId filter' });
      }
    }

    const ride = await Ride.findById(rideId);
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found' });
    }

    await assertApprovedMember(ride.groupId.toString(), req.user._id);

    const query = { rideId: ride._id };
    if (filterUserId) {
      query.userId = filterUserId;
    }

    const points = await LocationPoint.find(query)
      .sort({ recordedAt: 1 })
      .populate('userId', 'displayName vehicleType avatarUrl');

    const breakdown = computeRideBreakdown(points);
    const endMs = ride.endedAt ? new Date(ride.endedAt).getTime() : Date.now();
    const durationSeconds = Math.max(0, Math.round((endMs - new Date(ride.startedAt).getTime()) / 1000));

    res.json({
      ride: {
        _id: ride._id,
        groupId: ride.groupId,
        status: ride.status,
        startedAt: ride.startedAt,
        endedAt: ride.endedAt,
        durationSeconds
      },
      ...breakdown
    });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * GET /api/rides/:id/messages — Chat history + SOS notices for a ride.
 * Approved members of that ride's group only.
 */
router.get('/rides/:id/messages', auth, async (req, res) => {
  try {
    const { id: rideId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    const ride = await Ride.findById(rideId);
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found' });
    }

    await assertApprovedMember(ride.groupId.toString(), req.user._id);

    const messages = await Message.find({ rideId: ride._id })
      .sort({ createdAt: 1 })
      .populate('userId', 'displayName vehicleType');

    const sosAlerts = await Alert.find({ rideId: ride._id, type: 'sos' })
      .sort({ createdAt: 1 });

    const formattedMessages = messages.map((m) => ({
      _id: m._id,
      rideId: m.rideId,
      userId: m.userId?._id || m.userId,
      displayName: m.userId?.displayName || 'Rider',
      kind: m.kind,
      body: m.body,
      createdAt: m.createdAt
    }));

    const sosNotices = sosAlerts.map((a) => ({
      _id: `sos-${a._id}`,
      type: 'sos_notice',
      displayName: a.details?.displayName || 'Rider',
      createdAt: a.createdAt
    }));

    res.json({
      messages: formattedMessages,
      sosNotices
    });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * PUT /api/rides/:id/destination — Leader sets or updates the active ride's destination.
 * Body: { name: string, lat: number, lng: number }
 */
router.put('/rides/:id/destination', auth, sanitizeBody, async (req, res) => {
  try {
    const { id: rideId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    const { ride } = await assertRideLeader(rideId, req.user._id, { requireActive: true });

    const { name, lat, lng } = req.body;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
      return res.status(400).json({ error: 'Destination name must be a non-empty string (max 120 chars)' });
    }
    if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) {
      return res.status(400).json({ error: 'lat must be a finite number between -90 and 90' });
    }
    if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'lng must be a finite number between -180 and 180' });
    }

    ride.destination = {
      name: name.trim(),
      lat,
      lng
    };
    await ride.save();

    const groupId = ride.groupId.toString();
    const io = req.app.get('io');
    if (io) {
      io.to(groupId).emit('destination:set', {
        groupId,
        rideId: ride._id.toString(),
        destination: ride.destination
      });
    }

    res.json({ destination: ride.destination });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * DELETE /api/rides/:id/destination — Leader clears the active ride's destination.
 */
router.delete('/rides/:id/destination', auth, async (req, res) => {
  try {
    const { id: rideId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    const { ride } = await assertRideLeader(rideId, req.user._id, { requireActive: true });

    ride.destination = null;
    await ride.save();

    const groupId = ride.groupId.toString();
    const io = req.app.get('io');
    if (io) {
      io.to(groupId).emit('destination:set', {
        groupId,
        rideId: ride._id.toString(),
        destination: null
      });
    }

    res.json({ destination: null });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * Helper: safely quote a CSV field.
 */
function csvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * GET /api/rides/:id/export.csv — Export saved ride points with timestamps & delayMs.
 * Approved members of that ride's group only.
 */
router.get('/rides/:id/export.csv', auth, async (req, res) => {
  try {
    const { id: rideId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    const ride = await Ride.findById(rideId);
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found' });
    }

    await assertApprovedMember(ride.groupId.toString(), req.user._id);

    const points = await LocationPoint.find({ rideId: ride._id })
      .sort({ recordedAt: 1 })
      .populate('userId', 'displayName vehicleType');

    const header = 'rideId,userId,displayName,vehicleType,lat,lng,accuracy,speed,heading,recordedAt,receivedAt,delayMs';
    const rows = points.map((pt) => {
      const recMs = pt.recordedAt ? new Date(pt.recordedAt).getTime() : null;
      const rcvMs = pt.receivedAt ? new Date(pt.receivedAt).getTime() : null;
      const delayMs = recMs !== null && rcvMs !== null ? rcvMs - recMs : '';

      return [
        csvCell(ride._id.toString()),
        csvCell(pt.userId?._id ? pt.userId._id.toString() : pt.userId?.toString()),
        csvCell(pt.userId?.displayName || 'Rider'),
        csvCell(pt.userId?.vehicleType || 'bike'),
        csvCell(pt.lat),
        csvCell(pt.lng),
        csvCell(pt.accuracy ?? ''),
        csvCell(pt.speed ?? ''),
        csvCell(pt.heading ?? ''),
        csvCell(pt.recordedAt ? new Date(pt.recordedAt).toISOString() : ''),
        csvCell(pt.receivedAt ? new Date(pt.receivedAt).toISOString() : ''),
        csvCell(delayMs)
      ].join(',');
    });

    const csv = [header, ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ride-${ride._id}.csv"`);
    res.send(csv);
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * POST /api/rides/:id/points/batch — Upload buffered offline GPS points in a batch.
 * Approved members of that ride's group only. Max 500 points per request.
 */
router.post('/rides/:id/points/batch', auth, sanitizeBody, async (req, res) => {
  try {
    const { id: rideId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(rideId)) {
      return res.status(400).json({ error: 'Invalid ride ID' });
    }

    const ride = await Ride.findById(rideId);
    if (!ride) {
      return res.status(404).json({ error: 'Ride not found' });
    }

    await assertApprovedMember(ride.groupId.toString(), req.user._id);

    const { points } = req.body;
    if (!Array.isArray(points) || points.length === 0 || points.length > 500) {
      return res.status(400).json({ error: 'points must be a non-empty array (max 500)' });
    }

    const receivedAt = new Date();
    const docs = [];

    for (const pt of points) {
      if (
        !pt ||
        typeof pt.lat !== 'number' || !Number.isFinite(pt.lat) ||
        typeof pt.lng !== 'number' || !Number.isFinite(pt.lng)
      ) {
        return res.status(400).json({ error: 'Each point must have finite numeric lat and lng' });
      }

      docs.push({
        rideId: ride._id,
        userId: req.user._id,
        lat: pt.lat,
        lng: pt.lng,
        accuracy: typeof pt.accuracy === 'number' ? pt.accuracy : null,
        speed: typeof pt.speed === 'number' ? pt.speed : null,
        heading: typeof pt.heading === 'number' ? pt.heading : null,
        recordedAt: pt.sentAt ? new Date(pt.sentAt) : receivedAt,
        receivedAt
      });
    }

    await LocationPoint.insertMany(docs);
    res.status(201).json({ savedCount: docs.length });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

export default router;
