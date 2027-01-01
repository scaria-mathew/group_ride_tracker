import { Router } from 'express';
import crypto from 'crypto';
import { User } from '../models/User.js';
import { GroupMember } from '../models/GroupMember.js';
import { LocationPoint } from '../models/LocationPoint.js';
import { Alert } from '../models/Alert.js';
import { Message } from '../models/Message.js';
import { auth } from '../middleware/auth.js';
import { sanitizeBody } from '../middleware/validate.js';

const router = Router();

/**
 * Validate an optional avatarUrl (must be null or a base64 data:image/ string <= 150 KB).
 */
function validateAvatarUrl(avatarUrl) {
  if (avatarUrl === undefined || avatarUrl === null || avatarUrl === '') {
    return null;
  }
  if (typeof avatarUrl !== 'string' || !avatarUrl.startsWith('data:image/') || avatarUrl.length > 150000) {
    const err = new Error('Invalid profile photo (must be an image under 150 KB)');
    err.statusCode = 400;
    throw err;
  }
  return avatarUrl;
}

/**
 * POST /api/users — Create a new user profile
 *
 * Body: { displayName: string, vehicleType: "bike" | "car" | null, avatarUrl?: string | null }
 */
router.post('/', sanitizeBody, async (req, res) => {
  try {
    const { displayName, vehicleType, avatarUrl } = req.body;

    // displayName is required and must be a non-empty string
    if (!displayName || typeof displayName !== 'string' || !displayName.trim()) {
      return res.status(400).json({ error: 'displayName is required' });
    }

    // vehicleType must be "bike", "car", or null (Passenger)
    const allowedVehicles = ['bike', 'car', null];
    if (!allowedVehicles.includes(vehicleType === undefined ? null : vehicleType)) {
      return res.status(400).json({
        error: 'vehicleType must be "bike", "car", or null (for Passenger)'
      });
    }

    const cleanAvatar = validateAvatarUrl(avatarUrl);
    const token = crypto.randomBytes(32).toString('hex');

    const user = await User.create({
      displayName: displayName.trim(),
      vehicleType: vehicleType || null,
      avatarUrl: cleanAvatar,
      token
    });

    console.log(`[Users] Created user: ${user.displayName} (${user.vehicleType || 'passenger'})`);

    res.status(201).json({
      _id: user._id,
      displayName: user.displayName,
      vehicleType: user.vehicleType,
      avatarUrl: user.avatarUrl,
      token: user.token,
      createdAt: user.createdAt
    });
  } catch (err) {
    const status = err.statusCode || 500;
    console.error('[Users] Error creating user:', err.message);
    res.status(status).json({ error: err.message || 'Failed to create user profile' });
  }
});

/**
 * PATCH /api/users/me — Update caller's displayName, vehicleType, or avatarUrl.
 */
router.patch('/me', auth, sanitizeBody, async (req, res) => {
  try {
    const { displayName, vehicleType, avatarUrl } = req.body;

    if (displayName !== undefined) {
      if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 30) {
        return res.status(400).json({ error: 'displayName must be 1–30 characters' });
      }
      req.user.displayName = displayName.trim();
    }

    if (vehicleType !== undefined) {
      if (!['bike', 'car', null].includes(vehicleType)) {
        return res.status(400).json({ error: 'vehicleType must be "bike" or "car"' });
      }
      req.user.vehicleType = vehicleType;
    }

    if (avatarUrl !== undefined) {
      req.user.avatarUrl = validateAvatarUrl(avatarUrl);
    }

    await req.user.save();

    // Update live Socket.IO session data if user is currently connected
    const io = req.app.get('io');
    if (io) {
      const sockets = await io.in(`user:${req.user._id.toString()}`).fetchSockets();
      for (const s of sockets) {
        s.data.displayName = req.user.displayName;
        s.data.vehicleType = req.user.vehicleType;
        s.data.avatarUrl = req.user.avatarUrl || null;
      }
    }

    res.json({
      _id: req.user._id,
      displayName: req.user.displayName,
      vehicleType: req.user.vehicleType,
      avatarUrl: req.user.avatarUrl,
      token: req.user.token
    });
  } catch (err) {
    const status = err.statusCode || 500;
    res.status(status).json({ error: err.message || 'Failed to update profile' });
  }
});

/**
 * DELETE /api/users/me — Delete the caller's profile and all stored ride data
 * (location points, alerts, messages, and group memberships) per Brief §9.
 */
router.delete('/me', auth, async (req, res) => {
  try {
    const userId = req.user._id;

    await Promise.all([
      LocationPoint.deleteMany({ userId }),
      Alert.deleteMany({ userId }),
      Message.deleteMany({ userId }),
      GroupMember.deleteMany({ userId }),
      User.deleteOne({ _id: userId })
    ]);

    console.log(`[Users] Deleted profile & stored data for ${req.user.displayName} (${userId})`);
    res.json({ message: 'Your profile and stored data have been deleted' });
  } catch (err) {
    console.error('[Users] Error deleting user data:', err.message);
    res.status(500).json({ error: 'Failed to delete stored data' });
  }
});

export default router;
