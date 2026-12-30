const test = require('node:test');
const assert = require('node:assert/strict');
const liveGPS = require('../electron/locations');
const { indexPlaces, lookupPlace } = require('../electron/places');
const { makeBoardData } = require('../electron/board-data');
const now = 1700000000000;
const staff = { role: 'CAREGIVER', locationLat: 6.8, locationLng: 79.98, locationUpdatedAt: now - 60000 };
const point = { lat: 6.91833, lng: 79.86837, updatedAt: now };
const old = { lat: 6.91, lng: 79.85, timestamp: now / 1000 - 10 };
test('Newest timestamp wins across sources, including delayed snapshots from the same source', () => {
  for (const ordered of [true, false]) {
    const receive = liveGPS.createFeed();
    if (ordered) receive('firestore', { a: point });
    else receive('rtdb', { a: old });
    const best = ordered ? receive('rtdb', { a: old }) : receive('firestore', { a: point });
    assert.equal(best.a.lat, point.lat);
    assert.equal(receive('firestore', { a: old }).a, best.a);
    const next = receive('rtdb', { a: { ...old, timestamp: now + 1 } });
    assert.equal(next.a.lat, old.lat);
    assert.equal(receive('rtdb', {}).a.lat, point.lat);
    assert.equal(receive('firestore', null).a, undefined);
  }
});
test('Untimed updates follow changes for this person and ignore unrelated snapshot replays', () => {
  const receive = liveGPS.createFeed();
  const a = { lat: 7, lng: 80 };
  receive('fs', { a });
  const first = receive('rt', { a: { lat: 7.01, lng: 80 } });
  assert.equal(receive('fs', { a, b: point }).a, first.a);
  assert.equal(receive('fs', { a: { lat: 7.02, lng: 80 } }).a.lat, 7.02);
  assert.equal(receive('rt', { a: point }).a.lat, point.lat);
  assert.equal(receive('fs', { a: { lat: 7.04, lng: 80 } }).a.lat, point.lat);
});
test('Timestamps and coordinates normalize without mixing invalid points', () => {
  for (const t of [
    now,
    now / 1000,
    now * 1000,
    String(now),
    new Date(now).toISOString(),
    { seconds: now / 1000 },
    { _seconds: now / 1000 },
    { toMillis: () => now },
  ])
    assert.equal(liveGPS.timestamp(t), now);
  assert.equal(liveGPS.timestamp({ seconds: now / 1000, nanoseconds: 123000000 }), now + 123);
  assert.deepEqual(liveGPS.read({ latitude: '6.91833', longitude: '79.86837', lastUpdated: now }), point);
  for (const v of [
    { lat: true, lng: 4 },
    { lat: 0, lng: 0 },
    { lat: 6 },
    { lat: '', lng: 80 },
    { lat: 95, lng: 80 },
    { lat: 7, lng: 181 },
  ])
    assert.equal(liveGPS.read(v), undefined);
  const feed = liveGPS.createFeed();
  feed('rt', { a: point });
  assert.equal(feed('fs', { a: { lat: 7, updatedAt: now + 1 } }).a.lat, point.lat);
});
test('Profile refresh keeps the same GPS fix and place on both maps. Data stays off Operations.', () => {
  const board = makeBoardData({
    isNurseProfile: () => false,
    isApprovedStaff: () => true,
    getUserDistrict: () => '',
  });
  const feed = liveGPS.createFeed();
  let locations = feed('fs', { a: point });
  let user = liveGPS.profile(staff, 'a', locations.a);
  const build = () => board.build({ a: user }, [], locations, 'a', 0, now);
  const before = build();
  assert.equal(before.map.staff['CG-001'].place.name, 'National Hospital of Sri Lanka');
  assert.equal(before.map.staff['CG-001'].place.label, 'Mapped site');
  locations = feed('fs', { a: { ...point, lat: 6.92044, updatedAt: now + 1000 } });
  liveGPS.apply(user, locations.a);
  user = liveGPS.profile(staff, 'a', locations.a);
  const after = build();
  assert.equal(after.map.staff['CG-001'].place.label, 'Near');
  assert.deepEqual(after.map.points[0].pos, [user.locationLng, 6.92044]);
  assert.equal(after.map.staff['CG-001'].updated, now + 1000);
  assert.equal(after.map.points[0].id, before.map.points[0].id);
  assert.deepEqual(before.operations, after.operations);
  assert.doesNotMatch(JSON.stringify(after.operations), /Hospital|79.86837/);
  locations = feed('fs', {});
  liveGPS.apply(user, locations.a);
  const saved = build().map;
  assert.deepEqual(saved.points[0].pos, [staff.locationLng, staff.locationLat]);
  assert.equal(saved.staff['CG-001'].shared, false);
  assert.equal(saved.staff['CG-001'].updated, staff.locationUpdatedAt);
  assert.equal(liveGPS.profile({ ...staff, role: 'CLIENT' }, 'c', point)._mapPlace, undefined);
});
test('Local lookup distinguishes mapped grounds, a hole, nearby points and missing coverage', () => {
  const square = (d) => [
    [8000000 - d, 700000 - d],
    [8000000 + d, 700000 - d],
    [8000000 + d, 700000 + d],
    [8000000 - d, 700000 + d],
  ];
  const lookup = indexPlaces([[8000000, 700000, 'hospital', 'Example Hospital', [square(1200), square(10)]]]);
  assert.equal(lookup(7, 80.011).label, 'Mapped site');
  assert.equal(lookup(7, 80).label, 'Near');
  assert.equal(lookup(7, 80.0124).label, 'Near');
  assert.equal(lookup(7, 80.02), undefined);
  assert.equal(lookupPlace(0, 0), undefined);
});
