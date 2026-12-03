import { Router } from 'express';
import mongoose from 'mongoose';
import { Ride } from '../models/Ride.js';
import { auth } from '../middleware/auth.js';
import { assertLeader } from '../services/permissions.js';
import { clearGroupState } from '../services/alertEngine.js';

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

export default router;
