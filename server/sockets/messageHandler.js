import { GroupMember } from '../models/GroupMember.js';
import { Message } from '../models/Message.js';
import { Ride } from '../models/Ride.js';

export const QUICK_MESSAGES = [
  'Need a break',
  'Fuel stop',
  'Slow down',
  'Wait for me',
  'All OK',
  'Turn back?'
];

const MOVING_SPEED_THRESHOLD_MPS = 5;
const MESSAGE_RATE_LIMIT_MS = 1500;
const lastMessageByUser = new Map();

/**
 * Socket.IO handler for quick messages and stationary chat during an active ride.
 * - Approved members only, active ride only.
 * - Rate-limited per user (1.5s).
 * - Blocks free-text typing while moving (speed > 5 m/s); one-tap quick messages always allowed.
 */
export function registerMessageHandlers(io, socket, lastKnownByRoom) {
  socket.on('message:send', async (data) => {
    try {
      const roomId = socket.data.roomId;
      const userId = socket.data.authUserId;

      if (!socket.data.isGroupRoom || !roomId || !userId) {
        socket.emit('message:error', { error: 'Chat is only available inside an active group ride' });
        return;
      }

      const { kind, body } = data || {};

      if (kind !== 'quick' && kind !== 'text') {
        socket.emit('message:error', { error: 'Invalid message kind' });
        return;
      }

      if (typeof body !== 'string' || !body.trim() || body.trim().length > 200) {
        socket.emit('message:error', { error: 'Message must be a non-empty string (max 200 chars)' });
        return;
      }

      const cleanBody = body.trim();

      if (kind === 'quick' && !QUICK_MESSAGES.includes(cleanBody)) {
        socket.emit('message:error', { error: 'Invalid quick message preset' });
        return;
      }

      const membership = await GroupMember.findOne({
        groupId: roomId,
        userId,
        status: 'approved'
      });
      if (!membership) {
        socket.emit('message:error', { error: 'Only approved group members can send messages' });
        return;
      }

      const activeRide = await Ride.findOne({ groupId: roomId, status: 'active' });
      if (!activeRide) {
        socket.emit('message:error', { error: 'Messages can only be sent during an active ride' });
        return;
      }

      // Block free-text typing while moving (speed > 5 m/s)
      if (kind === 'text') {
        const cached = lastKnownByRoom.get(roomId)?.get(userId);
        const currentSpeed = cached?.speed ?? 0;
        if (typeof currentSpeed === 'number' && currentSpeed > MOVING_SPEED_THRESHOLD_MPS) {
          socket.emit('message:error', { error: 'Typing is off while moving. Use a quick message instead.' });
          return;
        }
      }

      // Rate-limit messages per user
      const now = Date.now();
      const lastSent = lastMessageByUser.get(userId) || 0;
      if (now - lastSent < MESSAGE_RATE_LIMIT_MS) {
        socket.emit('message:error', { error: 'Sending too fast. Please wait a moment.' });
        return;
      }
      lastMessageByUser.set(userId, now);

      const msgDoc = await Message.create({
        rideId: activeRide._id,
        userId,
        kind,
        body: cleanBody
      });

      io.to(roomId).emit('message:new', {
        _id: msgDoc._id.toString(),
        groupId: roomId,
        rideId: activeRide._id.toString(),
        userId,
        displayName: socket.data.displayName || 'Rider',
        kind: msgDoc.kind,
        body: msgDoc.body,
        createdAt: msgDoc.createdAt
      });
    } catch (err) {
      console.error('[Messages] Error sending message:', err.message);
      socket.emit('message:error', { error: 'Failed to send message' });
    }
  });
}
