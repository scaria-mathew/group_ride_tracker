/**
 * Integration tests for M4 (Quick Messages & Chat):
 * - Quick messages broadcast message:new and persist in DB
 * - Free-text message blocked when rider is moving (speed > 5 m/s)
 * - Rate-limiting blocks rapid-fire messages
 * - GET /api/rides/:id/messages: approved member allowed, non-member/pending rejected (403)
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

function requestRaw(method, path, token = null) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (token) headers['x-auth-token'] = token;
    const req = http.request({ hostname: 'localhost', port: config.port, path, method, headers }, (res) => {
      let chunks = '';
      res.on('data', c => chunks += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: chunks }));
    });
    req.on('error', reject);
    req.end();
  });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function runTests() {
  console.log('[Test M4] Starting Quick Messages & Chat tests...\n');

  const leader = (await requestJSON('POST', '/api/users', { displayName: 'ChatLeader', vehicleType: 'bike' })).body;
  const rider = (await requestJSON('POST', '/api/users', { displayName: 'ChatRider', vehicleType: 'bike' })).body;
  const pending = (await requestJSON('POST', '/api/users', { displayName: 'ChatPending', vehicleType: 'car' })).body;

  const group = (await requestJSON('POST', '/api/groups', { name: 'Chat Crew' }, leader.token)).body.group;
  await requestJSON('POST', '/api/groups/join', { code: group.code }, rider.token);
  await requestJSON('POST', '/api/groups/join', { code: group.code }, pending.token);
  await requestJSON('POST', `/api/groups/${group._id}/members/${rider._id}/approve`, null, leader.token);

  const ride = (await requestJSON('POST', `/api/groups/${group._id}/rides/start`, null, leader.token)).body.ride;

  const ls = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: leader.token } });
  const rs = ClientIO(`http://localhost:${config.port}`, { transports: ['websocket'], auth: { token: rider.token } });
  await Promise.all([new Promise(r => ls.on('connect', r)), new Promise(r => rs.on('connect', r))]);
  ls.emit('room:join', { roomId: group._id });
  rs.emit('room:join', { roomId: group._id });
  await wait(300);

  // 1. One-tap quick message broadcasts message:new
  let gotQuick = null;
  ls.once('message:new', (m) => { gotQuick = m; });
  rs.emit('message:send', { kind: 'quick', body: 'Fuel stop' });
  await wait(300);
  console.assert(gotQuick && gotQuick.body === 'Fuel stop' && gotQuick.kind === 'quick', 'Quick message failed');
  console.log('✓ 1. One-tap quick message broadcast message:new');

  // 2. Rate-limit blocks immediate second message (< 1.5s)
  let rateErr = null;
  rs.once('message:error', (d) => { rateErr = d.error; });
  rs.emit('message:send', { kind: 'quick', body: 'All OK' });
  await wait(200);
  console.assert(Boolean(rateErr), 'Expected rate-limit message:error');
  console.log('✓ 2. Rate-limit blocked rapid message');

  // 3. Free-text blocked while moving (speed > 5 m/s)
  await wait(1500);
  rs.emit('location:update', { rideId: ride._id, lat: 10.0, lng: 76.0, speed: 8.5, sentAt: new Date().toISOString() });
  await wait(200);
  let movingErr = null;
  rs.once('message:error', (d) => { movingErr = d.error; });
  rs.emit('message:send', { kind: 'text', body: 'Hello while riding' });
  await wait(200);
  console.assert(Boolean(movingErr), 'Expected message:error when typing while moving');
  console.log('✓ 3. Free-text blocked while moving (speed > 5 m/s)');

  // 4. GET /api/rides/:id/messages permissions & history
  const pendingRes = await requestJSON('GET', `/api/rides/${ride._id}/messages`, null, pending.token);
  console.assert(pendingRes.status === 403, `Expected 403 for pending user, got ${pendingRes.status}`);
  const okRes = await requestJSON('GET', `/api/rides/${ride._id}/messages`, null, leader.token);
  console.assert(okRes.status === 200 && okRes.body.messages.length === 1 && okRes.body.messages[0].body === 'Fuel stop', 'Expected 1 saved message');
  console.log('✓ 4. GET /api/rides/:id/messages enforced permissions (403/200) and returned saved message');

  // 5. GET /api/rides/:id/export.csv permissions, validation, and CSV format
  const csvPending = await requestRaw('GET', `/api/rides/${ride._id}/export.csv`, pending.token);
  console.assert(csvPending.status === 403, `Expected 403 on CSV for pending user, got ${csvPending.status}`);
  const csvBadId = await requestRaw('GET', '/api/rides/bad-id/export.csv', leader.token);
  console.assert(csvBadId.status === 400, `Expected 400 on bad ride ID, got ${csvBadId.status}`);
  const csvOk = await requestRaw('GET', `/api/rides/${ride._id}/export.csv`, leader.token);
  console.assert(csvOk.status === 200, `Expected 200 on CSV export, got ${csvOk.status}`);
  console.assert(String(csvOk.headers['content-type']).includes('text/csv'), 'Expected text/csv content-type');
  const csvLines = csvOk.text.trim().split('\n');
  console.assert(csvLines[0].startsWith('rideId,userId,displayName,vehicleType,lat,lng,accuracy,speed,heading,recordedAt,receivedAt,delayMs'), 'CSV header mismatch');
  console.assert(csvLines.length >= 2, 'Expected at least 1 data row in CSV');
  console.log('✓ 5. GET /api/rides/:id/export.csv enforced permissions and exported valid CSV with delayMs');

  // 5b. POST /api/rides/:id/points/batch (offline buffering upload)
  const batchPending = await requestJSON('POST', `/api/rides/${ride._id}/points/batch`, {
    points: [{ lat: 10.0, lng: 76.0 }]
  }, pending.token);
  console.assert(batchPending.status === 403, `Expected 403 on batch for pending user, got ${batchPending.status}`);

  const batchBad = await requestJSON('POST', `/api/rides/${ride._id}/points/batch`, {
    points: [{ lat: 'bad', lng: 76.0 }]
  }, leader.token);
  console.assert(batchBad.status === 400, `Expected 400 on invalid batch point, got ${batchBad.status}`);

  const batchOk = await requestJSON('POST', `/api/rides/${ride._id}/points/batch`, {
    points: [
      { lat: 10.001, lng: 76.001, speed: 6, sentAt: new Date(Date.now() - 8000).toISOString() },
      { lat: 10.002, lng: 76.002, speed: 7, sentAt: new Date(Date.now() - 4000).toISOString() }
    ]
  }, leader.token);
  console.assert(batchOk.status === 201 && batchOk.body.savedCount === 2, 'Expected 201 with savedCount=2');
  console.log('✓ 5b. POST /api/rides/:id/points/batch enforced permissions and saved 2 offline points');

  await requestJSON('POST', `/api/rides/${ride._id}/end`, null, leader.token);
  ls.disconnect();
  rs.disconnect();

  // 6. PATCH /api/users/me updates name/avatarUrl; DELETE /api/users/me deletes profile
  const patchRes = await requestJSON('PATCH', '/api/users/me', {
    displayName: 'ChatRiderUpdated',
    avatarUrl: 'data:image/jpeg;base64,AAAA'
  }, rider.token);
  console.assert(patchRes.status === 200 && patchRes.body.displayName === 'ChatRiderUpdated' && patchRes.body.avatarUrl === 'data:image/jpeg;base64,AAAA', 'PATCH /api/users/me failed');

  const delRes = await requestJSON('DELETE', '/api/users/me', null, rider.token);
  console.assert(delRes.status === 200, `Expected 200 on DELETE /api/users/me, got ${delRes.status}`);
  const afterDel = await requestJSON('GET', '/api/groups/my', null, rider.token);
  console.assert(afterDel.status === 401, `Expected 401 after deleting user data, got ${afterDel.status}`);
  console.log('✓ 6. PATCH /api/users/me and DELETE /api/users/me verified');

  console.log('\n[Test M4] All 6 Quick Messages, CSV & Delete-Data tests passed!');
  server.close(() => process.exit(0));
}

setTimeout(() => runTests().catch((e) => { console.error(e); process.exit(1); }), 1500);
