import { config } from '../config.js';
import { Alert } from '../models/Alert.js';
import { Group } from '../models/Group.js';
import { Ride } from '../models/Ride.js';

/**
 * Alerts Engine (M3):
 * Evaluates active rides on a server timer (every 5s by default) to detect:
 *  1. Stopped: speed < 1.5 m/s for >= 3 minutes (180s)
 *  2. Fell behind: distance from group leader > 1500 m for >= 60 seconds
 *  3. Stale member: no location update for >= 30 seconds (skips Stopped/Behind checks)
 *
 * Includes:
 *  - Fallback speed calculation (distance / dt) when GPS speed is null
 *  - Cooldown & "recovered" state: clears alert and emits 'alert:cleared' when member
 *    resumes moving or catches up to the leader
 */

// Per-group active tracking state: Map<groupId, GroupAlertState>
// GroupAlertState = { rideId, leaderId, members: Map<userId, MemberState> }
const groupStates = new Map();

let alertTimer = null;

/**
 * Haversine distance in meters between two lat/lng coordinates.
 */
export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Record an incoming location point for a member in an active ride.
 * Computes speed from consecutive points if GPS speed is null.
 */
export async function recordLocation({ groupId, rideId, userId, displayName, lat, lng, speed, receivedAt }) {
  if (!groupId || !rideId || !userId) return;

  let groupState = groupStates.get(groupId);
  if (!groupState || groupState.rideId !== rideId) {
    // Look up the group's leaderId once when initializing state for this ride
    let leaderId = null;
    try {
      const group = await Group.findById(groupId).select('leaderId');
      leaderId = group?.leaderId?.toString() || null;
    } catch {
      leaderId = null;
    }

    groupState = {
      rideId,
      leaderId,
      members: new Map()
    };
    groupStates.set(groupId, groupState);
  }

  const nowMs = receivedAt ? new Date(receivedAt).getTime() : Date.now();
  const prev = groupState.members.get(userId);

  // If GPS speed is null/undefined, compute speed from distance / time between consecutive points
  let computedSpeed = typeof speed === 'number' && Number.isFinite(speed) ? speed : null;
  if (computedSpeed === null && prev) {
    const dtSec = (nowMs - prev.lastUpdateMs) / 1000;
    if (dtSec > 0.5) {
      const dist = haversineMeters(prev.lat, prev.lng, lat, lng);
      computedSpeed = dist / dtSec;
    } else {
      computedSpeed = prev.speed;
    }
  }

  if (!prev) {
    groupState.members.set(userId, {
      userId,
      displayName: displayName || 'Rider',
      lat,
      lng,
      speed: computedSpeed ?? 0,
      lastUpdateMs: nowMs,
      isStale: false,
      stoppedSinceMs: null,
      behindSinceMs: null,
      activeStoppedAlertId: null,
      activeBehindAlertId: null,
      stoppedCooldownUntil: 0,
      behindCooldownUntil: 0
    });
    return;
  }

  prev.displayName = displayName || prev.displayName;
  prev.lat = lat;
  prev.lng = lng;
  prev.speed = computedSpeed ?? 0;
  prev.lastUpdateMs = nowMs;
  prev.isStale = false;
}

/**
 * Clear in-memory alert state for a group when its ride ends.
 */
export function clearGroupState(groupId) {
  groupStates.delete(groupId);
}

/**
 * Mark a member as deliberately idle (stopped sharing).
 * Removes them from active alert evaluation and clears any active stopped/behind alerts
 * so they are not flagged as Stale or Stopped while intentionally not sharing.
 */
export async function markMemberIdle(groupId, userId, io) {
  const groupState = groupStates.get(groupId);
  if (!groupState) return;

  const member = groupState.members.get(userId);
  if (!member) return;

  if (member.activeStoppedAlertId) {
    try { await Alert.findByIdAndUpdate(member.activeStoppedAlertId, { status: 'resolved' }); } catch {}
    if (io) {
      io.to(groupId).emit('alert:cleared', {
        alertId: member.activeStoppedAlertId,
        groupId,
        userId,
        displayName: member.displayName,
        type: 'stopped'
      });
    }
  }
  if (member.activeBehindAlertId) {
    try { await Alert.findByIdAndUpdate(member.activeBehindAlertId, { status: 'resolved' }); } catch {}
    if (io) {
      io.to(groupId).emit('alert:cleared', {
        alertId: member.activeBehindAlertId,
        groupId,
        userId,
        displayName: member.displayName,
        type: 'behind'
      });
    }
  }

  groupState.members.delete(userId);
}

/**
 * Evaluate all active rides once. Exported so unit tests can call it directly
 * with a mock `io` and controlled timestamps (`nowMs`).
 */
export async function evaluateAlerts(io, nowMs = Date.now()) {
  const {
    stoppedSpeedThresholdMps,
    stoppedDurationMs,
    behindDistanceThresholdMeters,
    behindDurationMs,
    cooldownMs
  } = config.alerts;
  const staleTimeoutMs = config.staleMemberTimeoutMs;

  for (const [groupId, groupState] of groupStates.entries()) {
    // Verify ride is still active in DB
    try {
      const ride = await Ride.findById(groupState.rideId).select('status');
      if (!ride || ride.status !== 'active') {
        groupStates.delete(groupId);
        continue;
      }
    } catch {
      continue;
    }

    // Check leader status for "Fell Behind" reference
    const leaderState = groupState.leaderId
      ? groupState.members.get(groupState.leaderId)
      : null;
    const leaderIsFresh =
      leaderState && nowMs - leaderState.lastUpdateMs <= staleTimeoutMs;

    for (const member of groupState.members.values()) {
      const timeSinceUpdate = nowMs - member.lastUpdateMs;

      // 1. Stale check (no update for >= 30s)
      if (timeSinceUpdate > staleTimeoutMs) {
        if (!member.isStale) {
          member.isStale = true;
          // Reset timers so stale members don't immediately trigger alerts on reconnect
          member.stoppedSinceMs = null;
          member.behindSinceMs = null;

          if (io) {
            io.to(groupId).emit('member:stale', {
              groupId,
              userId: member.userId,
              displayName: member.displayName,
              lastUpdateMs: member.lastUpdateMs
            });
          }
        }
        // Do NOT raise Stopped or Fell Behind alerts for stale members
        continue;
      }

      // 2. Stopped check (speed < 1.5 m/s for >= 3 minutes)
      if (member.speed < stoppedSpeedThresholdMps) {
        if (member.stoppedSinceMs === null) {
          member.stoppedSinceMs = nowMs;
        }
        const stoppedDuration = nowMs - member.stoppedSinceMs;

        if (
          stoppedDuration >= stoppedDurationMs &&
          !member.activeStoppedAlertId &&
          nowMs >= member.stoppedCooldownUntil
        ) {
          try {
            const alertDoc = await Alert.create({
              rideId: groupState.rideId,
              userId: member.userId,
              type: 'stopped',
              details: {
                displayName: member.displayName,
                lat: member.lat,
                lng: member.lng,
                durationMs: stoppedDuration
              },
              status: 'active'
            });

            member.activeStoppedAlertId = alertDoc._id.toString();

            const durationLabel = stoppedDuration < 60000
              ? `${Math.round(stoppedDuration / 1000)} s`
              : `${Math.round(stoppedDuration / 60000)} min`;

            if (io) {
              io.to(groupId).emit('alert:new', {
                alertId: member.activeStoppedAlertId,
                groupId,
                rideId: groupState.rideId,
                userId: member.userId,
                displayName: member.displayName,
                type: 'stopped',
                message: `${member.displayName} has stopped for ${durationLabel}`,
                createdAt: alertDoc.createdAt
              });
            }
          } catch (err) {
            console.error('[AlertEngine] Failed to create stopped alert:', err.message);
          }
        }
      } else {
        // Member is moving again -> reset stopped timer and clear active alert if any
        member.stoppedSinceMs = null;
        if (member.activeStoppedAlertId) {
          const clearedId = member.activeStoppedAlertId;
          member.activeStoppedAlertId = null;
          member.stoppedCooldownUntil = nowMs + cooldownMs;

          try {
            await Alert.findByIdAndUpdate(clearedId, { status: 'resolved' });
          } catch {
            // non-blocking
          }

          if (io) {
            io.to(groupId).emit('alert:cleared', {
              alertId: clearedId,
              groupId,
              userId: member.userId,
              displayName: member.displayName,
              type: 'stopped'
            });
          }
        }
      }

      // 3. Fell Behind check (distance from leader > 1500m for >= 60s)
      // Skip if leader is offline/stale or if this member IS the leader
      if (!leaderIsFresh || member.userId === groupState.leaderId) {
        member.behindSinceMs = null;
        continue;
      }

      const distFromLeader = haversineMeters(
        member.lat,
        member.lng,
        leaderState.lat,
        leaderState.lng
      );

      if (distFromLeader > behindDistanceThresholdMeters) {
        if (member.behindSinceMs === null) {
          member.behindSinceMs = nowMs;
        }
        const behindDuration = nowMs - member.behindSinceMs;

        if (
          behindDuration >= behindDurationMs &&
          !member.activeBehindAlertId &&
          nowMs >= member.behindCooldownUntil
        ) {
          try {
            const alertDoc = await Alert.create({
              rideId: groupState.rideId,
              userId: member.userId,
              type: 'behind',
              details: {
                displayName: member.displayName,
                distanceMeters: Math.round(distFromLeader),
                lat: member.lat,
                lng: member.lng
              },
              status: 'active'
            });

            member.activeBehindAlertId = alertDoc._id.toString();

            if (io) {
              io.to(groupId).emit('alert:new', {
                alertId: member.activeBehindAlertId,
                groupId,
                rideId: groupState.rideId,
                userId: member.userId,
                displayName: member.displayName,
                type: 'behind',
                distanceMeters: Math.round(distFromLeader),
                message: `${member.displayName} fell behind (${Math.round(distFromLeader)} m from leader)`,
                createdAt: alertDoc.createdAt
              });
            }
          } catch (err) {
            console.error('[AlertEngine] Failed to create behind alert:', err.message);
          }
        }
      } else {
        // Caught up -> reset behind timer and clear active alert if any
        member.behindSinceMs = null;
        if (member.activeBehindAlertId) {
          const clearedId = member.activeBehindAlertId;
          member.activeBehindAlertId = null;
          member.behindCooldownUntil = nowMs + cooldownMs;

          try {
            await Alert.findByIdAndUpdate(clearedId, { status: 'resolved' });
          } catch {
            // non-blocking
          }

          if (io) {
            io.to(groupId).emit('alert:cleared', {
              alertId: clearedId,
              groupId,
              userId: member.userId,
              displayName: member.displayName,
              type: 'behind'
            });
          }
        }
      }
    }
  }
}

/**
 * Start the periodic server timer for evaluating alerts (every 5s by default).
 */
export function startAlertTimer(io) {
  if (alertTimer) return;
  alertTimer = setInterval(() => {
    evaluateAlerts(io);
  }, config.alerts.checkIntervalMs);
  console.log(`[AlertEngine] Timer started (interval: ${config.alerts.checkIntervalMs}ms)`);
}

/**
 * Stop the alert timer (useful for graceful shutdown in tests).
 */
export function stopAlertTimer() {
  if (alertTimer) {
    clearInterval(alertTimer);
    alertTimer = null;
  }
}
