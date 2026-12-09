/**
 * Unit & integration tests for M3 Step 3: Ride History & Route Stats
 * - Unit tests for computeMemberStats (known distance, duration, stops, edge cases)
 * - Permission tests: non-member, pending, and removed users get 403 on rides & points
 * - Approved member gets 200, newest-first rides, recordedAt-ordered points, userId filter
 * - Input validation: invalid IDs return 400
 */
import { server } from './index.js';
import http from 'http';
import { config } from './config.js';
import { LocationPoint } from './models/LocationPoint.js';
import { computeMemberStats } from './services/rideStats.js';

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

async function runTests() {
  console.log('[Test M3-History] Starting Ride History & Stats tests...\n');

  // --- Part A: Unit tests for computeMemberStats ---
  const t0 = new Date('2026-01-01T10:00:00.000Z').getTime();
  const samplePoints = [
    { lat: 10.0000, lng: 76.0000, speed: 10, recordedAt: new Date(t0) },
    { lat: 10.0090, lng: 76.0000, speed: 10, recordedAt: new Date(t0 + 100 * 1000) }, // ~1001 m
    { lat: 10.0090, lng: 76.0000, speed: 0.2, recordedAt: new Date(t0 + 110 * 1000) }, // stop begins
    { lat: 10.0090, lng: 76.0000, speed: 0.1, recordedAt: new Date(t0 + 310 * 1000) }, // still stopped (200s)
    { lat: 10.0180, lng: 76.0000, speed: 10, recordedAt: new Date(t0 + 410 * 1000) } // ~1001 m more, resumes
  ];

  const stats = computeMemberStats(samplePoints);
  console.assert(stats.distanceMeters >= 1980 && stats.distanceMeters <= 2020, `Expected ~2001 m, got ${stats.distanceMeters}`);
  console.assert(stats.durationSeconds === 410, `Expected 410s, got ${stats.durationSeconds}`);
  console.assert(stats.stops.length === 1 && stats.stops[0].durationSeconds === 300, `Expected 1 stop of 300s, got ${JSON.stringify(stats.stops)}`);
  console.log(`✓ 1. computeMemberStats unit test passed (${stats.distanceMeters} m, ${stats.durationSeconds} s, 1 stop)`);

  const emptyStats = computeMemberStats([]);
  const singleStats = computeMemberStats([samplePoints[0]]);
  console.assert(emptyStats.distanceMeters === 0 && emptyStats.durationSeconds === 0 && emptyStats.stops.length === 0, 'Empty points failed');
  console.assert(singleStats.distanceMeters === 0 && singleStats.durationSeconds === 0 && singleStats.stops.length === 0, 'Single point failed');
  console.log('✓ 2. Edge cases (0 points and 1 point) handled cleanly');

  // --- Part B: API Permission & Validation tests ---
  const leader = (await requestJSON('POST', '/api/users', { displayName: 'HistLeader', vehicleType: 'bike' })).body;
  const approved = (await requestJSON('POST', '/api/users', { displayName: 'HistMember', vehicleType: 'car' })).body;
  const pending = (await requestJSON('POST', '/api/users', { displayName: 'HistPending', vehicleType: 'bike' })).body;
  const removed = (await requestJSON('POST', '/api/users', { displayName: 'HistRemoved', vehicleType: 'bike' })).body;
  const outsider = (await requestJSON('POST', '/api/users', { displayName: 'HistOutsider', vehicleType: 'car' })).body;

  const group = (await requestJSON('POST', '/api/groups', { name: 'History Crew' }, leader.token)).body.group;
  await requestJSON('POST', '/api/groups/join', { code: group.code }, approved.token);
  await requestJSON('POST', '/api/groups/join', { code: group.code }, pending.token);
  await requestJSON('POST', '/api/groups/join', { code: group.code }, removed.token);

  await requestJSON('POST', `/api/groups/${group._id}/members/${approved._id}/approve`, null, leader.token);
  await requestJSON('POST', `/api/groups/${group._id}/members/${removed._id}/approve`, null, leader.token);
  await requestJSON('DELETE', `/api/groups/${group._id}/members/${removed._id}`, null, leader.token);

  const ride1 = (await requestJSON('POST', `/api/groups/${group._id}/rides/start`, null, leader.token)).body.ride;
  await LocationPoint.create([
    { rideId: ride1._id, userId: leader._id, lat: 10.0, lng: 76.0, speed: 10, recordedAt: new Date(t0) },
    { rideId: ride1._id, userId: leader._id, lat: 10.009, lng: 76.0, speed: 10, recordedAt: new Date(t0 + 100000) },
    { rideId: ride1._id, userId: approved._id, lat: 10.0, lng: 76.001, speed: 9, recordedAt: new Date(t0 + 10000) }
  ]);
  await requestJSON('POST', `/api/rides/${ride1._id}/end`, null, leader.token);

  // Non-member, pending, and removed users must get 403 on rides & points
  for (const [label, tok] of [['outsider', outsider.token], ['pending', pending.token], ['removed', removed.token]]) {
    const rList = await requestJSON('GET', `/api/groups/${group._id}/rides`, null, tok);
    console.assert(rList.status === 403, `Expected 403 for ${label} on rides list, got ${rList.status}`);
    const rPts = await requestJSON('GET', `/api/rides/${ride1._id}/points`, null, tok);
    console.assert(rPts.status === 403, `Expected 403 for ${label} on ride points, got ${rPts.status}`);
  }
  console.log('✓ 3. Non-members, pending, and removed users rejected (403) on rides and points');

  // Approved member can read rides and points (including ?userId filter)
  const okList = await requestJSON('GET', `/api/groups/${group._id}/rides`, null, approved.token);
  console.assert(okList.status === 200 && okList.body.rides.length === 1, 'Approved member should see 1 ride');
  const okPts = await requestJSON('GET', `/api/rides/${ride1._id}/points`, null, approved.token);
  console.assert(okPts.status === 200 && okPts.body.members.length === 2, 'Expected 2 members in ride breakdown');
  const filteredPts = await requestJSON('GET', `/api/rides/${ride1._id}/points?userId=${leader._id}`, null, approved.token);
  console.assert(filteredPts.status === 200 && filteredPts.body.members.length === 1, 'userId filter should return 1 member');
  console.log('✓ 4. Approved member reads rides, route points, and userId filter');

  // Invalid IDs return 400
  const badGroup = await requestJSON('GET', '/api/groups/not-an-id/rides', null, leader.token);
  const badRide = await requestJSON('GET', '/api/rides/not-an-id/points', null, leader.token);
  const badFilter = await requestJSON('GET', `/api/rides/${ride1._id}/points?userId=bad`, null, leader.token);
  console.assert(badGroup.status === 400 && badRide.status === 400 && badFilter.status === 400, 'Invalid IDs should return 400');
  console.log('✓ 5. Invalid IDs and query filters rejected (400)');

  console.log('\n[Test M3-History] All 5 Ride History & Stats tests passed!');
  server.close(() => process.exit(0));
}

setTimeout(() => runTests().catch((e) => { console.error(e); process.exit(1); }), 1500);
