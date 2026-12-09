/**
 * Integration tests for M3 Step 2: Simple SOS end-to-end & permissions
 * - SOS rejected when no ride is active
 * - sos:trigger creates Alert and broadcasts sos:new with last-known location
 * - sos:ack ("I'm coming") updates responders and broadcasts sos:acked
 * - sos:resolve rejected for third-party member (neither sender nor leader)
 * - sos:resolve succeeds for sender or leader and broadcasts sos:resolved
 */
import { server } from './index.js';
import http from 'http';
import { config } from './config.js';
import { Alert } from './models/Alert.js';
import { assertSosResolver } from './services/permissions.js';
import { io as ClientIO } from '../client/node_modules/socket.io-client/build/esm/index.js';

function requestJSON(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-auth-token'] = token;
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    const req = http.request({ hostname: 'localhost', port: config.port, path, method, headers }, (res) => {
      let chunks = '';
      res.on('data', c => chunks += c);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(chunks) }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function runTests() {
  console.log('[Test M3-SOS] Starting SOS tests...\n');

  const leader = (await requestJSON('POST', '/api/users', { displayName: 'LeaderMeera', vehicleType: 'bike' })).body;
  const sender = (await requestJSON('POST', '/api/users', { displayName: 'SenderArjun', vehicleType: 'bike' })).body;
  const bystander = (await requestJSON('POST', '/api/users', { displayName: 'BystanderNisha', vehicleType: 'car' })).body;
  const pendingUser = (await requestJSON('POST', '/api/users', { displayName: 'PendingRahul', vehicleType: 'bike' })).body;

  const group = (await requestJSON('POST', '/api/groups', { name: 'SOS Test Crew' }, leader.token)).body.group;
  await requestJSON('POST', '/api/groups/join', { code: group.code }, sender.token);
  await requestJSON('POST', '/api/groups/join', { code: group.code }, bystander.token);
  await requestJSON('POST', '/api/groups/join', { code: group.code }, pendingUser.token); // stays pending
  await requestJSON('POST', `/api/groups/${group._id}/members/${sender._id}/approve`, null, leader.token);
  await requestJSON('POST', `/api/groups/${group._id}/members/${bystander._id}/approve`, null, leader.token);

  const leaderSocket = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: leader.token } });
  const senderSocket = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: sender.token } });
  const bystanderSocket = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: bystander.token } });

  await Promise.all([
    new Promise(r => leaderSocket.on('connect', r)),
    new Promise(r => senderSocket.on('connect', r)),
    new Promise(r => bystanderSocket.on('connect', r))
  ]);

  leaderSocket.emit('room:join', { roomId: group._id });
  senderSocket.emit('room:join', { roomId: group._id });
  bystanderSocket.emit('room:join', { roomId: group._id });
  await wait(300);

  // 1. SOS fails when no ride is active
  let inactiveError = null;
  senderSocket.once('sos:error', (d) => { inactiveError = d.error; });
  senderSocket.emit('sos:trigger', { lat: 10.0, lng: 76.0 });
  await wait(300);
  console.assert(Boolean(inactiveError), 'Expected sos:error when no ride is active');
  console.log('✓ 1. SOS rejected when no ride is active');

  // Start ride
  const ride = (await requestJSON('POST', `/api/groups/${group._id}/rides/start`, null, leader.token)).body.ride;

  // 2. Sender triggers SOS (rapid-tap 3 times) -> other phones receive sos:new only ONCE
  let sosNewCount = 0;
  let receivedSos = null;
  const countListener = (s) => {
    sosNewCount += 1;
    receivedSos = s;
  };
  leaderSocket.on('sos:new', countListener);
  senderSocket.emit('sos:trigger', { lat: 10.0123, lng: 76.0456 });
  senderSocket.emit('sos:trigger', { lat: 10.0123, lng: 76.0456 });
  senderSocket.emit('sos:trigger', { lat: 10.0123, lng: 76.0456 });
  await wait(400);
  leaderSocket.off('sos:new', countListener);
  console.assert(sosNewCount === 1, `Expected sos:new once on rapid-tap, got ${sosNewCount}`);
  console.assert(receivedSos && receivedSos.userId === sender._id && receivedSos.lat === 10.0123, 'Leader did not receive sos:new');
  console.log('✓ 2. sos:trigger rapid-tap broadcast sos:new only once with sender location');

  const alertId = receivedSos.alertId;

  // 2b. Duplicate SOS from same user is blocked (only 1 active Alert in DB)
  const senderSocket2 = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: sender.token } });
  await new Promise(r => senderSocket2.on('connect', r));
  senderSocket2.emit('room:join', { roomId: group._id });
  await wait(200);
  senderSocket2.emit('sos:trigger', { lat: 10.0123, lng: 76.0456 });
  await wait(300);
  const activeCount = await Alert.countDocuments({ rideId: ride._id, userId: sender._id, type: 'sos', status: 'active' });
  console.assert(activeCount === 1, `Expected 1 active SOS alert, got ${activeCount}`);
  senderSocket2.disconnect();
  console.log('✓ 2b. Duplicate SOS blocked (only 1 active Alert in DB)');

  // 2c. Non-approved (pending) user cannot join group room or trigger SOS
  const pendingSocket = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: pendingUser.token } });
  await new Promise(r => pendingSocket.on('connect', r));
  let roomErr = null;
  pendingSocket.once('room:error', (d) => { roomErr = d.error; });
  pendingSocket.emit('room:join', { roomId: group._id });
  await wait(300);
  console.assert(Boolean(roomErr), 'Expected room:error for non-approved (pending) user');

  let pendingSosErr = null;
  pendingSocket.once('sos:error', (d) => { pendingSosErr = d.error; });
  pendingSocket.emit('sos:trigger', { lat: 10.0, lng: 76.0 });
  await wait(300);
  console.assert(Boolean(pendingSosErr), 'Expected sos:error for non-approved user');
  pendingSocket.disconnect();
  console.log('✓ 2c. Non-approved (pending) user blocked from room:join and sos:trigger');

  // 3. Bystander acknowledges ("I'm coming") -> sos:acked received
  let ackData = null;
  senderSocket.once('sos:acked', (d) => { ackData = d; });
  bystanderSocket.emit('sos:ack', { alertId });
  await wait(300);
  console.assert(ackData && ackData.acknowledgedBy.some(a => a.userId === bystander._id), 'Expected bystander in acknowledgedBy');
  console.log('✓ 3. sos:ack added responder and broadcast sos:acked');

  // 4. Bystander (neither sender nor leader) cannot resolve SOS
  let resolveDenied = null;
  bystanderSocket.once('sos:error', (d) => { resolveDenied = d.error; });
  bystanderSocket.emit('sos:resolve', { alertId });
  await wait(300);
  console.assert(Boolean(resolveDenied), 'Expected sos:error when non-sender/non-leader tries to resolve');
  console.log('✓ 4. Third-party member blocked from resolving SOS on server');

  // 5. Leader resolves SOS -> stored as resolved_by_leader
  let resolvedData = null;
  senderSocket.once('sos:resolved', (d) => { resolvedData = d; });
  leaderSocket.emit('sos:resolve', { alertId });
  await wait(300);
  console.assert(resolvedData && resolvedData.alertId === alertId && resolvedData.resolution === 'resolved_by_leader', 'Expected resolved_by_leader');
  const leaderResolvedDoc = await Alert.findById(alertId);
  console.assert(leaderResolvedDoc.details.resolution === 'resolved_by_leader', 'DB should store resolved_by_leader');
  console.log('✓ 5. Leader resolved SOS (stored as resolved_by_leader)');

  // 6. Sender cancels their own SOS -> stored as cancelled_by_sender
  let secondSos = null;
  leaderSocket.once('sos:new', (s) => { secondSos = s; });
  // Wait out the 5s SOS rate limit if needed? Use a fresh sender or wait 5.1s?
  // Actually let's wait 5.1s so the same sender triggers a fresh SOS and cancels it themselves
  await wait(5100);
  senderSocket.emit('sos:trigger', { lat: 10.02, lng: 76.05 });
  await wait(400);
  console.assert(secondSos && secondSos.alertId, 'Expected second SOS to trigger');

  let cancelData = null;
  leaderSocket.once('sos:resolved', (d) => { cancelData = d; });
  senderSocket.emit('sos:resolve', { alertId: secondSos.alertId });
  await wait(300);
  console.assert(cancelData && cancelData.resolution === 'cancelled_by_sender', 'Expected cancelled_by_sender');
  const senderCancelledDoc = await Alert.findById(secondSos.alertId);
  console.assert(senderCancelledDoc.details.resolution === 'cancelled_by_sender', 'DB should store cancelled_by_sender');
  console.log('✓ 6. Sender cancelled own SOS (stored as cancelled_by_sender)');

  // 7. Unit tests for assertSosResolver (sender, leader, normal member, pending user)
  const senderPerm = await assertSosResolver(group._id, senderCancelledDoc, sender._id);
  console.assert(senderPerm.resolution === 'cancelled_by_sender', 'Sender should be allowed');
  const leaderPerm = await assertSosResolver(group._id, senderCancelledDoc, leader._id);
  console.assert(leaderPerm.resolution === 'resolved_by_leader', 'Leader should be allowed');

  let memberRejected = false;
  try { await assertSosResolver(group._id, senderCancelledDoc, bystander._id); } catch { memberRejected = true; }
  console.assert(memberRejected, 'Normal member should be rejected by assertSosResolver');

  let pendingRejected = false;
  try { await assertSosResolver(group._id, senderCancelledDoc, pendingUser._id); } catch { pendingRejected = true; }
  console.assert(pendingRejected, 'Pending user should be rejected by assertSosResolver');

  // 8. Leader is also the SOS sender -> must store cancelled_by_sender, not resolved_by_leader
  const leaderSosDoc = await Alert.create({
    rideId: ride._id,
    userId: leader._id,
    type: 'sos',
    details: { displayName: 'LeaderMeera', lat: 10.0, lng: 76.0, acknowledgedBy: [] },
    status: 'active'
  });
  const leaderSelfPerm = await assertSosResolver(group._id, leaderSosDoc, leader._id);
  console.assert(leaderSelfPerm.resolution === 'cancelled_by_sender', `Expected cancelled_by_sender when leader is sender, got ${leaderSelfPerm.resolution}`);
  await Alert.deleteOne({ _id: leaderSosDoc._id });
  console.log('✓ 8. Leader cancelling own SOS stores cancelled_by_sender');
  console.log('✓ 7. assertSosResolver unit tests passed (sender, leader, normal member, pending user)');

  await requestJSON('POST', `/api/rides/${ride._id}/end`, null, leader.token);
  leaderSocket.disconnect();
  senderSocket.disconnect();
  bystanderSocket.disconnect();

  console.log('\n[Test M3-SOS] All 5 SOS tests passed!');
  server.close(() => process.exit(0));
}

setTimeout(() => runTests().catch(e => { console.error(e); process.exit(1); }), 1500);
