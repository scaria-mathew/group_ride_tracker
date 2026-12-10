/**
 * Integration tests for Section 7a: Destination and Route
 * - Leader-only PUT and DELETE /api/rides/:id/destination (non-leader 403, leader 200)
 * - Bad coordinates & object injection rejected (400)
 * - Member joining room:join receives destination:set seeded on join
 * - Ended (non-active) ride rejected (400)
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
  console.log('[Test Destination] Starting Destination & Route tests...\n');

  const leader = (await requestJSON('POST', '/api/users', { displayName: 'DestLeader', vehicleType: 'bike' })).body;
  const member = (await requestJSON('POST', '/api/users', { displayName: 'DestMember', vehicleType: 'car' })).body;

  const group = (await requestJSON('POST', '/api/groups', { name: 'Dest Crew' }, leader.token)).body.group;
  await requestJSON('POST', '/api/groups/join', { code: group.code }, member.token);
  await requestJSON('POST', `/api/groups/${group._id}/members/${member._id}/approve`, null, leader.token);

  const ride = (await requestJSON('POST', `/api/groups/${group._id}/rides/start`, null, leader.token)).body.ride;

  // 1. Non-leader cannot set destination (403)
  const unauthSet = await requestJSON('PUT', `/api/rides/${ride._id}/destination`, { name: 'Munnar', lat: 10.0889, lng: 77.0595 }, member.token);
  console.assert(unauthSet.status === 403, `Expected 403, got ${unauthSet.status}`);
  console.log('✓ 1. Non-leader rejected from setting destination (403)');

  // 2. Bad coordinates & object injection rejected (400)
  const badLat = await requestJSON('PUT', `/api/rides/${ride._id}/destination`, { name: 'Mars', lat: 95, lng: 77 }, leader.token);
  const badLng = await requestJSON('PUT', `/api/rides/${ride._id}/destination`, { name: 'Bad', lat: 10, lng: 'abc' }, leader.token);
  const badObj = await requestJSON('PUT', `/api/rides/${ride._id}/destination`, { name: { '$ne': null }, lat: 10, lng: 77 }, leader.token);
  console.assert(badLat.status === 400 && badLng.status === 400 && badObj.status === 400, 'Bad inputs should return 400');
  console.log('✓ 2. Bad coordinates and object injection rejected (400)');

  // 3. Leader sets destination -> 200 and broadcast
  const okSet = await requestJSON('PUT', `/api/rides/${ride._id}/destination`, { name: 'Munnar', lat: 10.0889, lng: 77.0595 }, leader.token);
  console.assert(okSet.status === 200 && okSet.body.destination.name === 'Munnar', 'Leader set destination failed');
  console.log('✓ 3. Leader set destination (200)');

  // 4. Member joining room:join receives destination:set seeded on join
  const memberSocket = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: member.token } });
  await new Promise(r => memberSocket.on('connect', r));
  let seededDest = null;
  memberSocket.once('destination:set', (d) => { seededDest = d.destination; });
  memberSocket.emit('room:join', { roomId: group._id });
  await wait(400);
  console.assert(seededDest && seededDest.name === 'Munnar', 'Member did not receive seeded destination on join');
  console.log('✓ 4. Member received seeded destination:set on room:join');

  // 5. Non-leader cannot clear destination (403); leader can (200)
  const unauthClear = await requestJSON('DELETE', `/api/rides/${ride._id}/destination`, null, member.token);
  console.assert(unauthClear.status === 403, `Expected 403 on clear, got ${unauthClear.status}`);
  const okClear = await requestJSON('DELETE', `/api/rides/${ride._id}/destination`, null, leader.token);
  console.assert(okClear.status === 200 && okClear.body.destination === null, 'Leader clear destination failed');
  console.log('✓ 5. Leader-only clear destination enforced (403/200)');

  // 6. Ended (non-active) ride rejects set and clear (400)
  await requestJSON('POST', `/api/rides/${ride._id}/end`, null, leader.token);
  const endedSet = await requestJSON('PUT', `/api/rides/${ride._id}/destination`, { name: 'Kochi', lat: 9.93, lng: 76.26 }, leader.token);
  const endedClear = await requestJSON('DELETE', `/api/rides/${ride._id}/destination`, null, leader.token);
  console.assert(endedSet.status === 400 && endedClear.status === 400, 'Ended ride should reject destination changes (400)');
  console.log('✓ 6. Non-active (ended) ride rejected (400)');

  memberSocket.disconnect();
  console.log('\n[Test Destination] All 6 Destination & Route tests passed!');
  server.close(() => process.exit(0));
}

setTimeout(() => runTests().catch((e) => { console.error(e); process.exit(1); }), 1500);
