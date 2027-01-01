import { Router } from 'express';
import mongoose from 'mongoose';
import { GroupMember } from '../models/GroupMember.js';
import { User } from '../models/User.js';
import { auth } from '../middleware/auth.js';
import { assertLeader } from '../services/permissions.js';
import { markMemberIdle } from '../services/alertEngine.js';
import { removeFromRoomCache } from '../sockets/locationHandler.js';

const router = Router();

/**
 * POST /api/groups/:id/members/:userId/approve — Leader approves a pending join request.
 */
router.post('/:id/members/:userId/approve', auth, async (req, res) => {
  try {
    const { id: groupId, userId: targetUserId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(groupId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return res.status(400).json({ error: 'Invalid group or user ID' });
    }

    // Server-side permission check: only leader can approve
    await assertLeader(groupId, req.user._id);

    const targetMembership = await GroupMember.findOne({
      groupId,
      userId: targetUserId
    });

    if (!targetMembership) {
      return res.status(404).json({ error: 'Join request not found' });
    }

    targetMembership.status = 'approved';
    await targetMembership.save();

    const targetUser = await User.findById(targetUserId).select('displayName vehicleType');

    console.log(`[Members] Leader ${req.user.displayName} approved ${targetUser?.displayName || targetUserId}`);

    const payload = {
      groupId,
      userId: targetUserId,
      displayName: targetUser?.displayName || 'Rider',
      vehicleType: targetUser?.vehicleType || 'bike',
      role: targetMembership.role
    };

    const io = req.app.get('io');
    if (io) {
      // Notify the approved user's personal room so their WaitingApprovalPage advances
      io.to(`user:${targetUserId}`).emit('member:approved', payload);
      // Notify everyone already in the group room
      io.to(groupId).emit('member:approved', payload);
    }

    res.json({ message: 'Member approved', member: payload });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

/**
 * DELETE /api/groups/:id/members/me — Member leaves the group voluntarily.
 * Defined before /:userId so "me" is matched first.
 */
router.delete('/:id/members/me', auth, async (req, res) => {
  try {
    const { id: groupId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(groupId)) {
      return res.status(400).json({ error: 'Invalid group ID' });
    }

    const membership = await GroupMember.findOne({
      groupId,
      userId: req.user._id
    });

    if (!membership) {
      return res.status(404).json({ error: 'Membership not found' });
    }

    // Delete membership record so they can rejoin with a code later if they wish
    await GroupMember.deleteOne({ _id: membership._id });

    console.log(`[Members] ${req.user.displayName} left group ${groupId}`);

    const io = req.app.get('io');
    if (io) {
      await markMemberIdle(groupId, req.user._id.toString(), io);
      removeFromRoomCache(groupId, req.user._id.toString());
      io.in(`user:${req.user._id.toString()}`).socketsLeave(groupId);
      io.to(groupId).emit('member:removed', {
        groupId,
        userId: req.user._id.toString(),
        displayName: req.user.displayName,
        reason: 'left'
      });
    }

    res.json({ message: 'You have left the group' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to leave group' });
  }
});

/**
 * DELETE /api/groups/:id/members/:userId — Leader rejects a pending request or removes a member.
 */
router.delete('/:id/members/:userId', auth, async (req, res) => {
  try {
    const { id: groupId, userId: targetUserId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(groupId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return res.status(400).json({ error: 'Invalid group or user ID' });
    }

    // Server-side permission check: only leader can reject/remove
    await assertLeader(groupId, req.user._id);

    if (targetUserId === req.user._id.toString()) {
      return res.status(400).json({ error: 'Leader cannot remove themselves. Use leave group instead.' });
    }

    const targetMembership = await GroupMember.findOne({
      groupId,
      userId: targetUserId
    });

    if (!targetMembership) {
      return res.status(404).json({ error: 'Member not found' });
    }

    // Mark as removed (prevents immediate re-request spam)
    targetMembership.status = 'removed';
    await targetMembership.save();

    console.log(`[Members] Leader ${req.user.displayName} removed user ${targetUserId} from group ${groupId}`);

    const io = req.app.get('io');
    if (io) {
      await markMemberIdle(groupId, targetUserId, io);
      removeFromRoomCache(groupId, targetUserId);
      const payload = { groupId, userId: targetUserId, reason: 'removed' };
      io.to(`user:${targetUserId}`).emit('member:removed', payload);
      io.to(groupId).emit('member:removed', payload);
      // Immediately evict removed user's sockets from the live group room
      io.in(`user:${targetUserId}`).socketsLeave(groupId);
    }

    res.json({ message: 'Member removed', userId: targetUserId });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message });
  }
});

export default router;
