import dotenv from 'dotenv';
dotenv.config();

/**
 * Application configuration and constants
 * BCA Project Viva note: Centralizing constants here allows easy adjustment
 * for testing (e.g. overriding thresholds via environment variables).
 */
export const config = {
  port: process.env.PORT || 5000,
  mongodbUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/group_ride_tracker',
  clientUrl: process.env.CLIENT_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173'),
  corsOrigins: process.env.CORS_ORIGIN || process.env.CLIENT_URL || (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:5173'),
  nodeEnv: process.env.NODE_ENV || 'development',

  // Location update interval in milliseconds (default 4 seconds as per brief)
  locationUpdateIntervalMs: 4000,

  // Stale member timeout in milliseconds (default 30s without updates = stale marker)
  staleMemberTimeoutMs: (Number(process.env.STALE_SECONDS) || 30) * 1000,

  // Alert thresholds (overridable via environment variables for testing)
  alerts: {
    // How often the server timer evaluates active rides for alerts (5 seconds)
    checkIntervalMs: 5000,

    // Cooldown before the same alert type can re-trigger for a member after recovery (30 seconds)
    cooldownMs: 30000,

    // Stopped threshold: speed below 1.5 m/s for 3 minutes (180 seconds)
    stoppedSpeedThresholdMps: Number(process.env.STOPPED_SPEED_MS) || 1.5,
    stoppedDurationMs: (Number(process.env.STOPPED_SECONDS) || 180) * 1000,

    // Fell behind threshold: distance from leader above 1500 m for 60 seconds
    behindDistanceThresholdMeters: Number(process.env.FELL_BEHIND_DISTANCE_M) || 1500,
    behindDurationMs: (Number(process.env.FELL_BEHIND_SECONDS) || 60) * 1000
  }
};
