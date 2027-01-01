import { Router } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { Ride } from '../models/Ride.js';
import { auth } from '../middleware/auth.js';
import { sanitizeBody } from '../middleware/validate.js';
import { assertLeader } from '../services/permissions.js';

const router = Router();

/**
 * Simple in-memory rate limiter for POST /api/groups/join.
 * Prevents brute-forcing the 6-character group code (per brief §6).
 * Limits each IP and each userId to 10 join attempts per minute.
 */
const joinAttempts = new Map();
const JOIN_WINDOW_MS = 60 * 1000;
const MAX_JOIN_ATTEMPTS = 10;

function checkJoinRateLimit(req, res, next) {
  const now = Date.now();
  const keys = [`ip:${req.ip}`, `user:${req.user._id.toString()}`];

  for (const key of keys) {
    const entry = joinAttempts.get(key);
    if (!entry || now - entry.windowStart > JOIN_WINDOW_MS) {
      joinAttempts.set(key, { count: 1, windowStart: now });
    } else if (entry.count >= MAX_JOIN_ATTEMPTS) {
      return res.status(429).json({
        error: 'Too many join attempts. Please wait a minute and try again.'
      });
    } else {
      entry.count += 1;
    }
  }

  next();
}

/**
 * Generate a random 6-character group code using crypto.randomBytes.
 * Excludes ambiguous characters (0, O, 1, I, L) so riders can read it easily.
 */
function generateGroupCode() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

/**
 * GET /api/groups/my — Get the caller's active or pending group membership.
 * Used when the app reloads so the user returns to their group or waiting screen.
 */
router.get('/my', auth, async (req, res) => {
  try {
    const membership = await GroupMember.findOne({
      userId: req.user._id,
      status: { $in: ['approved', 'pending'] }
    }).sort({ joinedAt: -1 });

    if (!membership) {
      return res.json({ group: null, membership: null });
    }

    const group = await Group.findById(membership.groupId);
    if (!group) {
      return res.json({ group: null, membership: null });
    }

    // Only share group code with approved members
    res.json({
      group: {
        _id: group._id,
        name: group.name,
        code: membership.status === 'approved' ? group.code : undefined,
        leaderId: group.leaderId
      },
      membership: {
        role: membership.role,
        status: membership.status
      }
    });
  } catch (err) {
    console.error('[Groups] Error fetching my group:', err.message);
    res.status(500).json({ error: 'Failed to fetch current group' });
  }
});

/**
 * POST /api/groups — Create a new group.
 * The caller becomes the group leader and is automatically approved.
 * Body: { name: string }
 */
router.post('/', auth, sanitizeBody, async (req, res) => {
  try {
    const { name } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Group name is required' });
    }

    // Generate a unique 6-character code (retry if collision occurs)
    let code = generateGroupCode();
    let existing = await Group.findOne({ code });
    let attempts = 0;
    while (existing && attempts < 5) {
      code = generateGroupCode();
      existing = await Group.findOne({ code });
      attempts += 1;
    }

    const group = await Group.create({
      name: name.trim(),
      code,
      leaderId: req.user._id
    });

    // Creator becomes leader with approved status
    const membership = await GroupMember.create({
      groupId: group._id,
      userId: req.user._id,
      role: 'leader',
      status: 'approved'
    });

    console.log(`[Groups] "${group.name}" created by ${req.user.displayName} (code: ${group.code})`);

    res.status(201).json({
      group: {
        _id: group._id,
        name: group.name,
        code: group.code,
        leaderId: group.leaderId,
        createdAt: group.createdAt
      },
      membership: {
        role: membership.role,
        status: membership.status
      }
    });
  } catch (err) {
    console.error('[Groups] Error creating group:', err.message);
    res.status(500).json({ error: 'Failed to create group' });
  }
});

/**
 * POST /api/groups/join — Request to join a group using its 6-character code.
 * Creates a 'pending' membership request; the leader must approve it.
 * Body: { code: string }
 */
router.post('/join', auth, sanitizeBody, checkJoinRateLimit, async (req, res) => {
  try {
    const { code } = req.body;

    if (!code || typeof code !== 'string' || !code.trim()) {
      return res.status(400).json({ error: 'Group code is required' });
    }

    const normalizedCode = code.trim().toUpperCase().replace(/\s+/g, '');
    const group = await Group.findOne({ code: normalizedCode });

    if (!group) {
      return res.status(404).json({ error: 'No group found with that code' });
    }

    // Check if user already has a membership record in this group
    let membership = await GroupMember.findOne({
      groupId: group._id,
      userId: req.user._id
    });

    if (membership && membership.status !== 'removed') {
      // Already pending or approved — return current status
      return res.json({
        group: {
          _id: group._id,
          name: group.name,
          code: membership.status === 'approved' ? group.code : undefined
        },
        membership: {
          role: membership.role,
          status: membership.status
        }
      });
    }

    if (membership && membership.status === 'removed') {
      // Allow a previously removed member to send a fresh join request for leader approval
      membership.status = 'pending';
      membership.role = 'member';
      membership.joinedAt = new Date();
      await membership.save();
    } else {
      // Create new pending join request
      membership = await GroupMember.create({
        groupId: group._id,
        userId: req.user._id,
        role: 'member',
        status: 'pending'
      });
    }

    console.log(`[Groups] ${req.user.displayName} requested to join "${group.name}"`);

    // Notify the group room (leader) in real time via Socket.IO
    const io = req.app.get('io');
    if (io) {
      io.to(group._id.toString()).emit('member:request', {
        groupId: group._id.toString(),
        userId: req.user._id.toString(),
        displayName: req.user.displayName,
        vehicleType: req.user.vehicleType,
        joinedAt: membership.joinedAt
      });
    }

    res.status(201).json({
      group: {
        _id: group._id,
        name: group.name
      },
      membership: {
        role: membership.role,
        status: membership.status
      }
    });
  } catch (err) {
    console.error('[Groups] Error joining group:', err.message);
    res.status(500).json({ error: 'Failed to join group' });
  }
});

/**
 * GET /api/groups/:id — Get group details, approved members, and active ride.
 * Pending members only receive the group name and their pending status.
 * Leaders also receive pending join requests.
 */
router.get('/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid group ID' });
    }

    const group = await Group.findById(id);
    if (!group) {
      return res.status(404).json({ error: 'Group not found' });
    }

    // Verify the caller is a member of this group
    const callerMembership = await GroupMember.findOne({
      groupId: group._id,
      userId: req.user._id
    });

    if (!callerMembership || callerMembership.status === 'removed') {
      return res.status(403).json({ error: 'You are not a member of this group' });
    }

    // Pending users cannot see the group code, member list, or active ride
    if (callerMembership.status === 'pending') {
      return res.json({
        group: {
          _id: group._id,
          name: group.name
        },
        membership: {
          role: callerMembership.role,
          status: 'pending'
        },
        members: [],
        pendingRequests: [],
        activeRide: null
      });
    }

    // Approved member: load all approved members
    const approvedRecords = await GroupMember.find({
      groupId: group._id,
      status: 'approved'
    }).populate('userId', 'displayName vehicleType avatarUrl');

    const members = approvedRecords
      .filter((m) => m.userId)
      .map((m) => ({
        userId: m.userId._id,
        displayName: m.userId.displayName,
        vehicleType: m.userId.vehicleType,
        avatarUrl: m.userId.avatarUrl || null,
        role: m.role,
        joinedAt: m.joinedAt
      }));

    // Only the leader sees pending join requests
    let pendingRequests = [];
    if (callerMembership.role === 'leader') {
      const pendingRecords = await GroupMember.find({
        groupId: group._id,
        status: 'pending'
      }).populate('userId', 'displayName vehicleType avatarUrl');

      pendingRequests = pendingRecords
        .filter((m) => m.userId)
        .map((m) => ({
          userId: m.userId._id,
          displayName: m.userId.displayName,
          vehicleType: m.userId.vehicleType,
          avatarUrl: m.userId.avatarUrl || null,
          joinedAt: m.joinedAt
        }));
    }

    // Check if there is an active ride for this group
    const activeRide = await Ride.findOne({
      groupId: group._id,
      status: 'active'
    });

    res.json({
      group: {
        _id: group._id,
        name: group.name,
        code: group.code,
        leaderId: group.leaderId,
        createdAt: group.createdAt
      },
      membership: {
        role: callerMembership.role,
        status: callerMembership.status
      },
      members,
      pendingRequests,
      activeRide: activeRide
        ? {
            _id: activeRide._id,
            status: activeRide.status,
            startedAt: activeRide.startedAt,
            destination: activeRide.destination || null
          }
        : null
    });
  } catch (err) {
    console.error('[Groups] Error fetching group:', err.message);
    res.status(500).json({ error: 'Failed to load group details' });
  }
});

/**
 * PATCH /api/groups/:id — Update group name (leader only)
 */
router.patch('/:id', auth, sanitizeBody, async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid group ID' });
    }

    const { name } = req.body;
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 50) {
      return res.status(400).json({
        error: 'Group name must be between 2 and 50 characters'
      });
    }

    const { group } = await assertLeader(req.params.id, req.user._id);
    group.name = name.trim();
    await group.save();

    console.log(`[Groups] Leader ${req.user.displayName} renamed group ${group._id} to "${group.name}"`);

    const io = req.app.get('io');
    if (io) {
      io.to(group._id.toString()).emit('group:updated', {
        groupId: group._id.toString(),
        name: group.name
      });
    }

    res.json({
      group: {
        _id: group._id,
        name: group.name,
        code: group.code
      }
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('[Groups] Error updating group name:', err.message);
    res.status(500).json({ error: 'Failed to update group name' });
  }
});

export default router;
