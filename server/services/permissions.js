import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';
import { Ride } from '../models/Ride.js';

/**
 * Permission helpers (enforced on the server, never only in the UI).
 * BCA Viva note: Even if a user modifies the frontend JavaScript,
 * these server-side checks block unauthorized actions with 403 Forbidden.
 */

/**
 * Verify that the given user is the approved leader of the group.
 * Returns { group, membership } if valid, or throws an error with .statusCode.
 */
export async function assertLeader(groupId, userId) {
  const group = await Group.findById(groupId);
  if (!group) {
    const err = new Error('Group not found');
    err.statusCode = 404;
    throw err;
  }

  const membership = await GroupMember.findOne({
    groupId: group._id,
    userId,
    status: 'approved'
  });

  if (!membership || membership.role !== 'leader') {
    const err = new Error('Only the group leader can perform this action');
    err.statusCode = 403;
    throw err;
  }

  return { group, membership };
}

/**
 * Verify that the given user is an approved member (or leader) of the group.
 */
export async function assertApprovedMember(groupId, userId) {
  const membership = await GroupMember.findOne({
    groupId,
    userId,
    status: 'approved'
  });

  if (!membership) {
    const err = new Error('You must be an approved member of this group');
    err.statusCode = 403;
    throw err;
  }

  return membership;
}

/**
 * Verify that the given user is allowed to resolve/cancel an SOS alert.
 * Only an approved member who is either the SOS sender OR the group leader is allowed.
 * Pending or removed users are always rejected.
 */
export async function assertSosResolver(groupId, alertDoc, userId) {
  const membership = await GroupMember.findOne({
    groupId,
    userId,
    status: 'approved'
  });

  if (!membership) {
    const err = new Error('Only approved group members can resolve an SOS');
    err.statusCode = 403;
    throw err;
  }

  const group = await Group.findById(groupId).select('leaderId');
  const isSender = alertDoc.userId.toString() === userId.toString();
  const isLeader = Boolean(group && group.leaderId.toString() === userId.toString());

  if (!isSender && !isLeader) {
    const err = new Error('Only the SOS sender or group leader can resolve this SOS');
    err.statusCode = 403;
    throw err;
  }

  return {
    isSender,
    isLeader,
    resolution: isSender ? 'cancelled_by_sender' : 'resolved_by_leader'
  };
}

/**
 * Verify that the given user is the approved leader of the ride's group,
 * and optionally require the ride to be active.
 */
export async function assertRideLeader(rideId, userId, { requireActive = false } = {}) {
  const ride = await Ride.findById(rideId);
  if (!ride) {
    const err = new Error('Ride not found');
    err.statusCode = 404;
    throw err;
  }

  if (requireActive && ride.status !== 'active') {
    const err = new Error('Ride is not active');
    err.statusCode = 400;
    throw err;
  }

  const { group, membership } = await assertLeader(ride.groupId.toString(), userId);
  return { ride, group, membership };
}
