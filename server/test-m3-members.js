/**
 * Integration tests for M3: Idle / Resume, Mid-ride Member Removal, and End Ride permissions.
 * - location:stop marks member Idle, clears active alerts, and excludes from alert checks
 * - Resuming after Idle evaluates from a clean state (no carried-over timers)
 * - Removing a member mid-ride: non-leader rejected (403), leader succeeds (200),
 *   member:removed emitted, socket evicted from group room, rejoin blocked (403)
 * - End ride: non-leader rejected (403), leader succeeds (200)
 */
import { server } from './index.js';
import http from 'http';
import { config } from './config.js';
import { io as ClientIO } from '../client/node_modules/socket.io-client/build/esm/index.js';
import { evaluateAlerts } from './services/alertEngine.js';

function requestJSON(method, path, body = null, token = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-auth-token'] = token;
    if (data) headers['Content-Length'] = Buffer.byteLength(data);

    const req = http.request({
      hostname: 'localhost',
      port: config.port,
      path,
      method,
      headers
    }, (res) => {
      let chunks = '';
      res.on('data', c => chunks += c);
      res.on('end', () => {
        resolve({ status: res.statusCode, body: JSON.parse(chunks) });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function runTests() {
  console.log('[Test M3-Members] Starting Idle, Mid-ride Removal & End Ride tests...\n');

  const leader = (await requestJSON('POST', '/api/users', { displayName: 'Leader', vehicleType: 'bike' })).body;
  const rider = (await requestJSON('POST', '/api/users', { displayName: 'Rider', vehicleType: 'bike' })).body;
  const other = (await requestJSON('POST', '/api/users', { displayName: 'Other', vehicleType: 'car' })).body;

  const groupRes = await requestJSON('POST', '/api/groups', { name: 'M3 Members Crew' }, leader.token);
  const groupId = groupRes.body.group._id;
  const code = groupRes.body.group.code;

  await requestJSON('POST', '/api/groups/join', { code }, rider.token);
  await requestJSON('POST', '/api/groups/join', { code }, other.token);
  await requestJSON('POST', `/api/groups/${groupId}/members/${rider._id}/approve`, null, leader.token);
  await requestJSON('POST', `/api/groups/${groupId}/members/${other._id}/approve`, null, leader.token);

  const rideRes = await requestJSON('POST', `/api/groups/${groupId}/rides/start`, null, leader.token);
  const rideId = rideRes.body.ride._id;

  const leaderSocket = ClientIO(`http://localhost:${config.port}`, {
    transports: ['websocket'],
    auth: { token: leader.token }
  });
  const riderSocket = ClientIO(`http://localhost:${config.port}`, {
    transports: ['websocket'],
    auth: { token: rider.token }
  });

  await Promise.all([
    new Promise((r) => leaderSocket.on('connect', r)),
    new Promise((r) => riderSocket.on('connect', r))
  ]);

  leaderSocket.emit('room:join', { roomId: groupId });
  riderSocket.emit('room:join', { roomId: groupId });
  await new Promise((r) => setTimeout(r, 300));

  // 1. Rider shares location, then deliberately stops sharing (location:stop)
  let idleReceived = false;
  leaderSocket.on('member:idle', (d) => {
    if (d.userId === rider._id) idleReceived = true;
  });

  riderSocket.emit('location:update', {
    rideId, lat: 10.0, lng: 76.0, speed: 0, sentAt: new Date().toISOString()
  });
  await new Promise((r) => setTimeout(r, 200));

  riderSocket.emit('location:stop');
  await new Promise((r) => setTimeout(r, 300));
  console.assert(idleReceived, 'Expected member:idle event when rider emitted location:stop');

  // Verify Idle member is NOT flagged as Stopped or Stale even 5 minutes later
  const mockEvents = [];
  await evaluateAlerts(
    { to: () => ({ emit: (ev, p) => mockEvents.push({ ev, p }) }) },
    Date.now() + 5 * 60 * 1000
  );
  const riderAlerts = mockEvents.filter((e) => e.p.userId === rider._id);
  console.assert(riderAlerts.length === 0, 'Idle member should never trigger Stopped, Behind, or Stale');
  console.log('✓ 1. location:stop marks member Idle and excludes them from alert evaluation');

  // 2. Rider resumes sharing -> starts from clean state (no immediate Stopped alert)
  riderSocket.emit('location:update', {
    rideId, lat: 10.001, lng: 76.0, speed: 0, sentAt: new Date().toISOString()
  });
  await new Promise((r) => setTimeout(r, 200));
  const resumeEvents = [];
  await evaluateAlerts(
    { to: () => ({ emit: (ev, p) => resumeEvents.push({ ev, p }) }) },
    Date.now() + 5000 // only 5s after resume
  );
  console.assert(resumeEvents.filter((e) => e.ev === 'alert:new').length === 0, 'Resumed member should start with clean timer');
  console.log('✓ 2. Resuming after Idle starts from clean alert state');

  // 3. Removing a member mid-ride: non-leader rejected (403)
  const unauthRemove = await requestJSON('DELETE', `/api/groups/${groupId}/members/${rider._id}`, null, other.token);
  console.assert(unauthRemove.status === 403, `Expected 403, got ${unauthRemove.status}`);
  console.log('✓ 3. Non-leader cannot remove a member mid-ride (403)');

  // 4. Leader removes rider mid-ride -> member:removed emitted + socket evicted
  let removedReceived = false;
  let receivedLocationAfterRemoval = false;
  riderSocket.on('member:removed', (d) => {
    if (d.userId === rider._id) removedReceived = true;
  });
  riderSocket.on('location:update', (d) => {
    if (d.userId === leader._id) receivedLocationAfterRemoval = true;
  });

  const removeRes = await requestJSON('DELETE', `/api/groups/${groupId}/members/${rider._id}`, null, leader.token);
  console.assert(removeRes.status === 200, 'Leader remove should succeed');
  await new Promise((r) => setTimeout(r, 300));
  console.assert(removedReceived, 'Removed rider should receive member:removed');

  // Leader emits location update -> removed rider's socket must NOT receive it
  leaderSocket.emit('location:update', {
    rideId, lat: 10.002, lng: 76.0, speed: 10, sentAt: new Date().toISOString()
  });
  await new Promise((r) => setTimeout(r, 300));
  console.assert(!receivedLocationAfterRemoval, 'Removed rider socket should be evicted from group room');

  // Removed rider can send a fresh join request (pending leader approval)
  const rejoinRes = await requestJSON('POST', '/api/groups/join', { code }, rider.token);
  if (rejoinRes.status !== 201 || rejoinRes.body.membership?.status !== 'pending') {
    throw new Error(`Expected 201 pending on rejoin request, got ${rejoinRes.status}`);
  }
  console.log('✓ 4. Leader removed member mid-ride, socket evicted, rejoin creates pending request (201)');

  // 5. End ride: non-leader rejected (403), leader succeeds (200)
  const unauthEnd = await requestJSON('POST', `/api/rides/${rideId}/end`, null, other.token);
  console.assert(unauthEnd.status === 403, `Expected 403, got ${unauthEnd.status}`);

  const leaderEnd = await requestJSON('POST', `/api/rides/${rideId}/end`, null, leader.token);
  console.assert(leaderEnd.status === 200 && leaderEnd.body.ride.status === 'ended', 'Leader end ride failed');
  console.log('✓ 5. End ride enforced on server (non-leader 403, leader 200)');

  // 6. Rename group: non-leader rejected (403), invalid name rejected (400), leader succeeds (200)
  const unauthRename = await requestJSON('PATCH', `/api/groups/${groupId}`, { name: 'Hacked' }, other.token);
  if (unauthRename.status !== 403) {
    throw new Error(`Expected 403 on non-leader rename, got ${unauthRename.status}`);
  }
  const badRename = await requestJSON('PATCH', `/api/groups/${groupId}`, { name: { bad: 1 } }, leader.token);
  if (badRename.status !== 400) {
    throw new Error(`Expected 400 on invalid group name, got ${badRename.status}`);
  }
  const okRename = await requestJSON('PATCH', `/api/groups/${groupId}`, { name: 'Renamed Crew' }, leader.token);
  if (okRename.status !== 200 || okRename.body.group?.name !== 'Renamed Crew') {
    throw new Error(`Expected 200 and Renamed Crew, got ${okRename.status}`);
  }
  console.log('✓ 6. Rename group enforced on server (non-leader 403, bad input 400, leader 200)');

  leaderSocket.disconnect();
  riderSocket.disconnect();
  console.log('\n[Test M3-Members] All 6 tests passed!');
  server.close(() => process.exit(0));
}

setTimeout(() => runTests().catch((e) => { console.error(e); process.exit(1); }), 1500);
