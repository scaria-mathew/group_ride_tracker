import { Group } from '../models/Group.js';
import { GroupMember } from '../models/GroupMember.js';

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
