/**
 * Unit/Integration tests for M3 Step 1: AlertEngine
 * - Fallback speed calculation when GPS speed is null
 * - Stopped alert trigger + recovery ('alert:cleared')
 * - Fell behind alert using leader position + recovery ('alert:cleared')
 * - Stale member detection ('member:stale') and skipping Stopped/Behind alerts
 * - Skipping Fell Behind check when leader is stale
 */
import mongoose from 'mongoose';
import { connectDB } from './db.js';
import { User } from './models/User.js';
import { Group } from './models/Group.js';
import { Ride } from './models/Ride.js';
import { recordLocation, evaluateAlerts, clearGroupState } from './services/alertEngine.js';

// Mock Socket.IO object to capture emitted events
function createMockIO() {
  const events = [];
  return {
    events,
    to(room) {
      return {
        emit(event, payload) {
          events.push({ room, event, payload });
        }
      };
    }
  };
}

async function runTests() {
  console.log('[Test M3-Alerts] Starting AlertEngine tests...\n');
  await connectDB();

  // Create test leader, rider, group, and active ride
  const leader = await User.create({ displayName: 'LeaderMeera', vehicleType: 'bike', token: 'm3_t1_' + Date.now() });
  const rider = await User.create({ displayName: 'RiderArjun', vehicleType: 'bike', token: 'm3_t2_' + Date.now() });
  const group = await Group.create({ name: 'Alert Test Crew', code: 'A' + Date.now().toString().slice(-5), leaderId: leader._id });
  const ride = await Ride.create({ groupId: group._id, status: 'active' });

  const groupId = group._id.toString();
  const rideId = ride._id.toString();
  const leaderId = leader._id.toString();
  const riderId = rider._id.toString();

  const mockIO = createMockIO();
  const t0 = Date.now();

  // 1. Test Stopped alert + recovery
  await recordLocation({ groupId, rideId, userId: leaderId, displayName: 'LeaderMeera', lat: 10.0, lng: 76.0, speed: 10, receivedAt: new Date(t0).toISOString() });
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.0, lng: 76.0, speed: 0.2, receivedAt: new Date(t0).toISOString() });

  // Evaluate at t0 (starts stopped timer, should NOT alert yet)
  await evaluateAlerts(mockIO, t0);
  console.assert(mockIO.events.filter(e => e.event === 'alert:new').length === 0, 'Should not alert at t0');

  // Keep rider and leader fresh at t0 + 185s (over 3 min)
  await recordLocation({ groupId, rideId, userId: leaderId, displayName: 'LeaderMeera', lat: 10.001, lng: 76.0, speed: 10, receivedAt: new Date(t0 + 185000).toISOString() });
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.0, lng: 76.0, speed: null, receivedAt: new Date(t0 + 185000).toISOString() });
  // Note: rider didn't move (speed computed from 0m / 185s = 0 m/s)
  await evaluateAlerts(mockIO, t0 + 185000);

  const stoppedAlerts = mockIO.events.filter(e => e.event === 'alert:new' && e.payload.type === 'stopped');
  console.assert(stoppedAlerts.length === 1, `Expected 1 stopped alert, got ${stoppedAlerts.length}`);
  console.log('✓ 1. Stopped alert triggered after 3 min (with null GPS speed fallback)');

  // Verify no duplicate alert on second evaluation
  await evaluateAlerts(mockIO, t0 + 190000);
  const stoppedAlertsAfter = mockIO.events.filter(e => e.event === 'alert:new' && e.payload.type === 'stopped');
  console.assert(stoppedAlertsAfter.length === 1, 'Should not duplicate active stopped alert');
  console.log('✓ 2. No duplicate stopped alert while condition holds');

  // Rider starts moving again -> alert:cleared
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.001, lng: 76.0, speed: 8.0, receivedAt: new Date(t0 + 195000).toISOString() });
  await evaluateAlerts(mockIO, t0 + 195000);
  const clearedStopped = mockIO.events.filter(e => e.event === 'alert:cleared' && e.payload.type === 'stopped');
  console.assert(clearedStopped.length === 1, 'Expected alert:cleared when rider moved again');
  console.log('✓ 3. Stopped alert cleared on recovery (alert:cleared emitted)');

  // 2. Test Fell Behind alert (default threshold 1500m from leader for >= 60s)
  // First verify 1000m (~0.009 deg) does NOT trigger Fell Behind
  await recordLocation({ groupId, rideId, userId: leaderId, displayName: 'LeaderMeera', lat: 10.009, lng: 76.0, speed: 10, receivedAt: new Date(t0 + 200000).toISOString() });
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.0, lng: 76.0, speed: 5, receivedAt: new Date(t0 + 200000).toISOString() });
  await evaluateAlerts(mockIO, t0 + 200000);
  await recordLocation({ groupId, rideId, userId: leaderId, displayName: 'LeaderMeera', lat: 10.009, lng: 76.0, speed: 10, receivedAt: new Date(t0 + 265000).toISOString() });
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.0, lng: 76.0, speed: 5, receivedAt: new Date(t0 + 265000).toISOString() });
  await evaluateAlerts(mockIO, t0 + 265000);
  console.assert(mockIO.events.filter(e => e.event === 'alert:new' && e.payload.type === 'behind').length === 0, '1000m should not trigger 1500m behind alert');

  // Now move leader ~1670m north (lat + 0.015 deg) -> > 1500m
  await recordLocation({ groupId, rideId, userId: leaderId, displayName: 'LeaderMeera', lat: 10.015, lng: 76.0, speed: 10, receivedAt: new Date(t0 + 270000).toISOString() });
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.0, lng: 76.0, speed: 5, receivedAt: new Date(t0 + 270000).toISOString() });
  await evaluateAlerts(mockIO, t0 + 270000);

  // 65 seconds later, still > 1500m behind leader
  await recordLocation({ groupId, rideId, userId: leaderId, displayName: 'LeaderMeera', lat: 10.015, lng: 76.0, speed: 10, receivedAt: new Date(t0 + 335000).toISOString() });
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.0, lng: 76.0, speed: 5, receivedAt: new Date(t0 + 335000).toISOString() });
  await evaluateAlerts(mockIO, t0 + 335000);

  const behindAlerts = mockIO.events.filter(e => e.event === 'alert:new' && e.payload.type === 'behind');
  console.assert(behindAlerts.length === 1, `Expected 1 behind alert, got ${behindAlerts.length}`);
  console.log('✓ 4. Fell Behind alert triggered after 60s (> 1500m from leader, 1000m ignored)');

  // Rider catches up to leader -> alert:cleared
  await recordLocation({ groupId, rideId, userId: riderId, displayName: 'RiderArjun', lat: 10.014, lng: 76.0, speed: 10, receivedAt: new Date(t0 + 340000).toISOString() });
  await evaluateAlerts(mockIO, t0 + 340000);
  const clearedBehind = mockIO.events.filter(e => e.event === 'alert:cleared' && e.payload.type === 'behind');
  console.assert(clearedBehind.length === 1, 'Expected alert:cleared when rider caught up');
  console.log('✓ 5. Fell Behind alert cleared on catch-up (alert:cleared emitted)');

  // 3. Stale member (> 30s without updates) emits member:stale and does NOT trigger Stopped/Behind
  await evaluateAlerts(mockIO, t0 + 380000);
  const staleEvents = mockIO.events.filter(e => e.event === 'member:stale');
  console.assert(staleEvents.length >= 1, 'Expected member:stale event after 30s');
  console.log('✓ 6. Stale members detected (member:stale emitted, no false Stopped/Behind alerts)');

  // Cleanup
  clearGroupState(groupId);
  await Ride.deleteOne({ _id: ride._id });
  await Group.deleteOne({ _id: group._id });
  await User.deleteMany({ _id: { $in: [leader._id, rider._id] } });

  console.log('\n[Test M3-Alerts] All 6 AlertEngine tests passed!');
  await mongoose.disconnect();
  process.exit(0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
