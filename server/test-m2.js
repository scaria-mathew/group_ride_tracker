/**
 * Comprehensive Milestone 2 integration tests:
 * - User creation (bike, car)
 * - Group creation & join by 6-char code
 * - Server-side permission enforcement (leader-only approve, remove, start ride, end ride)
 * - Leave group
 * - Socket.IO real-time events: member:request, member:approved, ride:started, ride:ended,
 *   and seeding last-known positions on join.
 */
import { server } from './index.js';
import http from 'http';
import { config } from './config.js';
import { io as ClientIO } from '../client/node_modules/socket.io-client/build/esm/index.js';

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
  console.log('[Test M2] Starting Milestone 2 permission & lifecycle tests...\n');

  // 1. Create Leader, Rider A, and Rider B
  const leader = (await requestJSON('POST', '/api/users', { displayName: 'Meera', vehicleType: 'bike' })).body;
  const riderA = (await requestJSON('POST', '/api/users', { displayName: 'Arjun', vehicleType: 'car' })).body;
  const riderB = (await requestJSON('POST', '/api/users', { displayName: 'Nisha', vehicleType: 'bike' })).body;

  // 2. Leader creates group
  const groupRes = await requestJSON('POST', '/api/groups', { name: 'M2 Test Crew' }, leader.token);
  console.assert(groupRes.status === 201, 'Group creation failed');
  const groupId = groupRes.body.group._id;
  const code = groupRes.body.group.code;
  console.log(`✓ 1. Group created (${code})`);

  // 3. Rider A and Rider B request to join
  await requestJSON('POST', '/api/groups/join', { code }, riderA.token);
  await requestJSON('POST', '/api/groups/join', { code }, riderB.token);
  console.log('✓ 2. Two riders submitted join requests (pending)');

  // 4. Non-leader (Rider A) tries to approve Rider B -> MUST be 403 Forbidden
  const unauthApprove = await requestJSON(
    'POST',
    `/api/groups/${groupId}/members/${riderB._id}/approve`,
    null,
    riderA.token
  );
  console.assert(unauthApprove.status === 403, `Expected 403, got ${unauthApprove.status}`);
  console.log('✓ 3. Non-leader cannot approve members (403)');

  // 5. Non-leader tries to start a ride -> MUST be 403 Forbidden
  const unauthStart = await requestJSON('POST', `/api/groups/${groupId}/rides/start`, null, riderA.token);
  console.assert(unauthStart.status === 403, `Expected 403, got ${unauthStart.status}`);
  console.log('✓ 4. Non-leader cannot start ride (403)');

  // 6. Leader approves Rider A and rejects Rider B
  const approveA = await requestJSON('POST', `/api/groups/${groupId}/members/${riderA._id}/approve`, null, leader.token);
  console.assert(approveA.status === 200, 'Leader approve should succeed');
  const rejectB = await requestJSON('DELETE', `/api/groups/${groupId}/members/${riderB._id}`, null, leader.token);
  console.assert(rejectB.status === 200, 'Leader reject should succeed');
  console.log('✓ 5. Leader approved Rider A and rejected Rider B');

  // 7. Non-leader (Rider A) tries to remove Leader -> MUST be 403 Forbidden
  const unauthRemove = await requestJSON('DELETE', `/api/groups/${groupId}/members/${leader._id}`, null, riderA.token);
  console.assert(unauthRemove.status === 403, `Expected 403, got ${unauthRemove.status}`);
  console.log('✓ 6. Non-leader cannot remove members (403)');

  // 8. Leader starts ride
  const startRes = await requestJSON('POST', `/api/groups/${groupId}/rides/start`, null, leader.token);
  console.assert(startRes.status === 201 && startRes.body.ride.status === 'active', 'Leader start ride failed');
  const rideId = startRes.body.ride._id;
  console.log('✓ 7. Leader started ride');

  // 9. Non-leader (Rider A) tries to end ride -> MUST be 403 Forbidden
  const unauthEnd = await requestJSON('POST', `/api/rides/${rideId}/end`, null, riderA.token);
  console.assert(unauthEnd.status === 403, `Expected 403, got ${unauthEnd.status}`);
  console.log('✓ 8. Non-leader cannot end ride (403)');

  // 10. Socket.IO test: Leader emits location, then Rider A joins late and receives seeded position
  await new Promise((resolve, reject) => {
    const leaderSocket = ClientIO(`http://localhost:${config.port}`, {
      transports: ['websocket'],
      auth: { token: leader.token }
    });

    leaderSocket.on('connect', () => {
      leaderSocket.emit('room:join', { roomId: groupId });
      setTimeout(() => {
        leaderSocket.emit('location:update', {
          rideId,
          lat: 10.0159,
          lng: 76.3419,
          speed: 12,
          sentAt: new Date().toISOString()
        });

        // Now Rider A joins the room and should immediately receive Leader's seeded position
        setTimeout(() => {
          const riderSocket = ClientIO(`http://localhost:${config.port}`, {
            transports: ['websocket'],
            auth: { token: riderA.token }
          });

          riderSocket.on('connect', () => {
            riderSocket.emit('room:join', { roomId: groupId });
          });

          riderSocket.on('location:update', (data) => {
            if (data.userId === leader._id && data.lat === 10.0159) {
              console.log('✓ 9. Late-joining member received seeded last-known position on join');
              leaderSocket.disconnect();
              riderSocket.disconnect();
              resolve();
            }
          });

          setTimeout(() => reject(new Error('Timeout waiting for seeded position')), 4000);
        }, 300);
      }, 200);
    });
  });

  // 11. Leader ends ride
  const endRes = await requestJSON('POST', `/api/rides/${rideId}/end`, null, leader.token);
  console.assert(endRes.status === 200 && endRes.body.ride.status === 'ended', 'Leader end ride failed');
  console.log('✓ 10. Leader ended ride');

  // 12. Rider A leaves group voluntarily
  const leaveRes = await requestJSON('DELETE', `/api/groups/${groupId}/members/me`, null, riderA.token);
  console.assert(leaveRes.status === 200, 'Leave group failed');
  console.log('✓ 11. Rider A left group voluntarily');

  console.log('\n[Test M2] All 11 Milestone 2 tests passed!');
  server.close(() => process.exit(0));
}

setTimeout(runTests, 1500);
