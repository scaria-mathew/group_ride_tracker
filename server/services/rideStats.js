import { config } from '../config.js';
import { haversineMeters } from './alertEngine.js';

/**
 * Pure calculation helpers for Ride History statistics (M3 Step 3).
 * Placed in services/ so they can be unit tested directly with known points.
 */

/**
 * Compute distance (meters), duration (seconds), and stops for a single
 * member's points array (must be sorted by recordedAt ascending).
 *
 * @param {Array} points - LocationPoint objects { lat, lng, speed, recordedAt }
 * @param {object} options - optional thresholds for unit testing
 * @returns {{ distanceMeters: number, durationSeconds: number, stops: Array }}
 */
export function computeMemberStats(points, options = {}) {
  const speedThreshold = options.speedThresholdMps ?? config.alerts.stoppedSpeedThresholdMps;
  const stopMinMs = options.stopMinMs ?? config.alerts.stoppedDurationMs;

  if (!Array.isArray(points) || points.length === 0) {
    return { distanceMeters: 0, durationSeconds: 0, stops: [] };
  }

  if (points.length === 1) {
    return { distanceMeters: 0, durationSeconds: 0, stops: [] };
  }

  let distanceMeters = 0;
  const firstTime = new Date(points[0].recordedAt).getTime();
  const lastTime = new Date(points[points.length - 1].recordedAt).getTime();
  const durationSeconds = Math.max(0, Math.round((lastTime - firstTime) / 1000));

  const stops = [];
  let stopStartMs = null;
  let stopAnchor = null;

  for (let i = 0; i < points.length; i++) {
    const curr = points[i];
    const currTime = new Date(curr.recordedAt).getTime();

    let speedMps = typeof curr.speed === 'number' && Number.isFinite(curr.speed) ? curr.speed : null;

    if (i > 0) {
      const prev = points[i - 1];
      const prevTime = new Date(prev.recordedAt).getTime();
      const segDist = haversineMeters(prev.lat, prev.lng, curr.lat, curr.lng);
      distanceMeters += segDist;

      if (speedMps === null) {
        const dtSec = (currTime - prevTime) / 1000;
        speedMps = dtSec > 0 ? segDist / dtSec : 0;
      }
    } else if (speedMps === null) {
      speedMps = 0;
    }

    if (speedMps < speedThreshold) {
      if (stopStartMs === null) {
        stopStartMs = currTime;
        stopAnchor = { lat: curr.lat, lng: curr.lng };
      }
    } else if (stopStartMs !== null) {
      const stopDurationMs = currTime - stopStartMs;
      if (stopDurationMs >= stopMinMs) {
        stops.push({
          lat: stopAnchor.lat,
          lng: stopAnchor.lng,
          durationSeconds: Math.round(stopDurationMs / 1000)
        });
      }
      stopStartMs = null;
      stopAnchor = null;
    }
  }

  // Close trailing stop if ride ended while stopped
  if (stopStartMs !== null) {
    const stopDurationMs = lastTime - stopStartMs;
    if (stopDurationMs >= stopMinMs) {
      stops.push({
        lat: stopAnchor.lat,
        lng: stopAnchor.lng,
        durationSeconds: Math.round(stopDurationMs / 1000)
      });
    }
  }

  return {
    distanceMeters: Math.round(distanceMeters),
    durationSeconds,
    stops
  };
}

/**
 * Group an array of populated LocationPoints by userId and compute stats per member.
 */
export function computeRideBreakdown(points, options = {}) {
  const byUser = new Map();

  for (const pt of points) {
    const uid = pt.userId?._id ? pt.userId._id.toString() : pt.userId?.toString();
    if (!uid) continue;

    if (!byUser.has(uid)) {
      byUser.set(uid, {
        userId: uid,
        displayName: pt.userId?.displayName || 'Rider',
        vehicleType: pt.userId?.vehicleType || 'bike',
        avatarUrl: pt.userId?.avatarUrl || null,
        points: []
      });
    }

    byUser.get(uid).points.push({
      lat: pt.lat,
      lng: pt.lng,
      accuracy: pt.accuracy ?? null,
      speed: pt.speed,
      recordedAt: pt.recordedAt,
      receivedAt: pt.receivedAt || null
    });
  }

  const members = [];
  let maxDistanceMeters = 0;
  let totalStops = 0;
  let delaySum = 0;
  let delayCount = 0;
  let accSum = 0;
  let accCount = 0;

  for (const pt of points) {
    if (pt.recordedAt && pt.receivedAt) {
      const delay = new Date(pt.receivedAt).getTime() - new Date(pt.recordedAt).getTime();
      if (Number.isFinite(delay)) {
        delaySum += Math.max(0, delay);
        delayCount += 1;
      }
    }
    if (typeof pt.accuracy === 'number' && Number.isFinite(pt.accuracy)) {
      accSum += pt.accuracy;
      accCount += 1;
    }
  }

  for (const entry of byUser.values()) {
    const stats = computeMemberStats(entry.points, options);
    if (stats.distanceMeters > maxDistanceMeters) {
      maxDistanceMeters = stats.distanceMeters;
    }
    totalStops += stats.stops.length;

    members.push({
      userId: entry.userId,
      displayName: entry.displayName,
      vehicleType: entry.vehicleType,
      avatarUrl: entry.avatarUrl,
      points: entry.points,
      distanceMeters: stats.distanceMeters,
      durationSeconds: stats.durationSeconds,
      stops: stats.stops
    });
  }

  return {
    memberCount: members.length,
    distanceMeters: maxDistanceMeters,
    stopCount: totalStops,
    avgDelayMs: delayCount > 0 ? Math.round(delaySum / delayCount) : null,
    avgAccuracyMeters: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : null,
    members
  };
}
