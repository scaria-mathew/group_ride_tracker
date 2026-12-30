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
 * POST /api/users — Create a new user profile
 *
 * Body: { displayName: string, vehicleType: "bike" | "car" | null }
 *
 * How it works:
 * 1. Validate that displayName is a non-empty string.
 * 2. vehicleType must be "bike", "car", or null (null = Passenger).
 * 3. Generate a random 32-byte hex token (unique identifier for this user).
 * 4. Save to MongoDB and return the user data + token.
 * 5. The client stores this token in localStorage and sends it with every request.
 *
 * Passengers: when the user picks "Passenger" on the join screen, the client
 * sends vehicleType: null. Passengers can view the map but don't share location.
 */
router.post('/', sanitizeBody, async (req, res) => {
  try {
    const { displayName, vehicleType } = req.body;

    // --- Validation ---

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

    // --- Generate a unique random token ---
    // crypto.randomBytes is cryptographically secure (better than Math.random)
    const token = crypto.randomBytes(32).toString('hex');

    // --- Create the user document ---
    const user = await User.create({
      displayName: displayName.trim(),
      vehicleType: vehicleType || null, // Normalize empty string to null
      token
    });

    console.log(`[Users] Created user: ${user.displayName} (${user.vehicleType || 'passenger'})`);

    // Return user info and token (client saves token in localStorage)
    res.status(201).json({
      _id: user._id,
      displayName: user.displayName,
      vehicleType: user.vehicleType,
      token: user.token,
      createdAt: user.createdAt
    });
  } catch (err) {
    console.error('[Users] Error creating user:', err.message);
    res.status(500).json({ error: 'Failed to create user profile' });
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
