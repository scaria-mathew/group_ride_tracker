import { User } from '../models/User.js';

/**
 * Authentication middleware: resolves user from x-auth-token header.
 *
 * How it works (BCA Viva note):
 * 1. Client stores a random token in localStorage after creating a profile.
 * 2. Every API call sends this token in the "x-auth-token" header.
 * 3. This middleware finds the matching User document and attaches it to req.user.
 * 4. If the token is missing or invalid, we reject with 401 Unauthorized.
 *
 * This is NOT password-based auth — it's a simple token identity for the MVP.
 */
export async function auth(req, res, next) {
  try {
    const token = req.headers['x-auth-token'];

    // Token must be present and must be a string (block NoSQL injection objects)
    if (!token || typeof token !== 'string') {
      return res.status(401).json({ error: 'Missing or invalid auth token' });
    }

    // Look up user by their unique token
    const user = await User.findOne({ token });

    if (!user) {
      return res.status(401).json({ error: 'Invalid token — user not found' });
    }

    // Attach user document to request so route handlers can use it
    req.user = user;
    next();
  } catch (err) {
    console.error('[Auth Middleware] Error:', err.message);
    res.status(500).json({ error: 'Server error during authentication' });
  }
}
