const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { createFeedTracker, newestFirst, leadMillis } = require('../electron/alert-rules');
const { attachAlerts } = require('../electron/native-alerts');
const { makeBoardData } = require('../electron/board-data');
const { createJobWriter, localJobTime } = require('../electron/manual-jobs');

test('dashboard module parses without executing Firebase calls', () => {
  const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
  const script = html.split('<script type="module">')[1].split('</script>')[0];
  const run = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: script });
  assert.equal(run.status, 0, run.stderr.toString());
});

test('mixed lead timestamp formats sort by submission time with missing dates last', () => {
  const items = [
    {},
    { timestamp: 1700000000 },
    { createdAt: '2024-01-01T00:00:00Z' },
    { timestamp: { seconds: 1700000000, nanoseconds: 15000000 } },
    { timestamp: 1700000000001 },
    { timestamp: { toMillis: () => 1800000000000 } },
  ];
  assert.deepEqual(
    items.sort(newestFirst).map(leadMillis),
    [1800000000000, 1704067200000, 1700000000015, 1700000000001, 1700000000000, 0],
  );
});
const snap = (data = [], fromCache = false) => ({
  metadata: { fromCache },
  docs: data.map(({ id, pending, ...obj }) => ({
    id,
    data: () => obj,
    metadata: { hasPendingWrites: pending },
  })),
});
test('initial load, cache, metadata, tab sync and repeated writes do not replay old events', () => {
  const read = createFeedTracker();
  const a = { id: 'old', status: 'PENDING' },
    b = { id: 'new', status: 'PENDING' };
  assert.deepEqual(read('bookings', snap([], true)), []);
  assert.deepEqual(read('bookings', snap([a])), []);
  assert.deepEqual(read('bookings', snap([a, b], true)), []);
  assert.deepEqual(read('bookings', snap([a, b])), ['job']);
  assert.deepEqual(read('bookings', snap([b, a])), []);
  b.status = 'ACCEPTED';
  b.replacementRequested = true;
  assert.deepEqual(read('bookings', snap([a, b])), ['accepted', 'replacement']);
  b.hasComplaint = true;
  b.paymentSlipUrl = 'file';
  assert.deepEqual(read('bookings', snap([a, b])), ['complaint', 'payment']);
  assert.deepEqual(read('bookings', snap([a, b])), []);
  const job = { id: 'manual', status: 'SCHEDULED', pending: true };
  read('manual', snap());
  assert.deepEqual(read('manual', snap([job])), []);
  job.pending = false;
  assert.deepEqual(read('manual', snap([job])), ['manual']);
  job.status = 'ACTIVE';
  assert.deepEqual(read('manual', snap([job])), ['manualStarted']);
});
test('lead categories and per-booking geofence cooldown', () => {
  const read = createFeedTracker();
  read('leads', snap());
  read('alerts', snap());
  assert.deepEqual(
    read('leads', snap([{ id: 'a', type: 'TOURIST' }, { id: 'b', type: 'STAFF' }, { id: 'c' }])),
    ['webJob', 'application', 'lead'],
  );
  const zone = (id) => ({ id, message: 'Geofence', bookingId: 'a' });
  assert.deepEqual(read('alerts', snap([zone(1)]), 0), ['area']);
  assert.deepEqual(read('alerts', snap([zone(2)]), 1000), []);
  assert.deepEqual(read('alerts', snap([zone(3)]), 300000), ['area']);
});
test('desktop notifications accept only the main window, restore on click and clear on logout', () => {
  const ipcMain = new EventEmitter();
  const main = new EventEmitter();
  const web = (main.webContents = new EventEmitter());
  const senderFrame = (web.mainFrame = { url: 'file:///index.html' });
  const ev = { sender: web, senderFrame };
  let sent, restored, shown;
  web.send = (...args) => (sent = args);
  main.isDestroyed = () => false;
  main.isMinimized = () => true;
  main.restore = () => (restored = true);
  main.show = main.focus = () => {};
  class Notification extends EventEmitter {
    static isSupported() {
      return true;
    }
    constructor(opt) {
      super();
      this.options = opt;
    }
    show() {
      shown = this;
    }
    close() {
      this.closed = true;
    }
  }
  attachAlerts(main, { ipcMain, Notification }, 'icon');
  ipcMain.emit('admin-alert:show', ev, 'arbitrary text', 1);
  ipcMain.emit('admin-alert:show', { ...ev, senderFrame: {} }, 'job', 1);
  assert.equal(shown, undefined);
  ipcMain.emit('admin-alert:show', ev, 'job', 2);
  assert.ok(shown.options.silent);
  assert.match(shown.options.title, /× 2/);
  shown.emit('click');
  assert.ok(restored);
  assert.deepEqual(sent, ['admin-alert:open', 'job']);
  ipcMain.emit('admin-alert:clear', ev);
  assert.ok(shown.closed);
  main.emit('closed');
  assert.equal(ipcMain.listenerCount('admin-alert:show'), 0);
});
test('map only gets opted-in staff names and never gets private contact details', () => {
  const data = makeBoardData({
    isNurseProfile: () => false,
    getUserDistrict: () => 'Kandy',
    isApprovedStaff: () => true,
  });
  const people = {
    a: {
      id: 'a',
      role: 'CAREGIVER',
      name: 'Example Person',
      phone: '98765432',
      locationLat: 7,
      locationLng: 80,
    },
  };
  const job = { id: 'job', status: 'ACTIVE', manual: true, caregiverId: 'a' };
  const base = [people, [job], {}, 'a', 0, Date.now()];
  const privateView = data.build(...base);
  const enabled = data.build(...base, true);
  assert.doesNotMatch(JSON.stringify(privateView), /Example Person|98765432/);
  assert.equal(enabled.map.staff['CG-001'].name, 'Example Person');
  assert.equal(enabled.map.staff['CG-001'].job, 'MA-001');
  assert.doesNotMatch(JSON.stringify(enabled.operations), /Example Person|98765432/);
});
function jobs() {
  const db = {
    'users/x': { role: 'CAREGIVER', isVerified: true, name: 'X' },
    'website_leads/l': { status: 'NEW' },
  };
  const write = createJobWriter({
    db,
    adminId: () => 'admin',
    isApprovedStaff: (u) => u.isVerified,
    doc: (_, key, id) => key + '/' + id,
    runTransaction: (_, fn) =>
      fn({
        get: async (k) => ({ data: () => db[k] }),
        update: (k, d) => Object.assign(db[k], d),
        set: (k, d) => (db[k] = d),
      }),
  });
  return { db, write };
}
test('direct job needs no lead, blocks double assignment and protects a newer job on close', async () => {
  const { db, write } = jobs(),
    u = db['users/x'];
  const input = {
    id: 'A',
    caregiverId: 'x',
    clientName: 'Private name',
    status: 'ACTIVE',
    startAt: Date.now(),
  };
  await write('create', input);
  assert.equal(db['manual_assignments/A'].createdBy, 'admin');
  assert.equal(db['website_leads/l'].status, 'NEW');
  assert.equal(u.isBusy, true);
  assert.doesNotMatch(JSON.stringify(u), /Private name/);
  await assert.rejects(write('create', { ...input, id: 'B' }), /available/);
  u.manualAssignmentId = 'other';
  await write('end', input);
  assert.equal(u.isBusy, true);
});
test('website job scheduling, activation, lead uniqueness, release and local time', async () => {
  const { db, write } = jobs(),
    u = db['users/x'];
  const input = { id: 'A', caregiverId: 'x', leadId: 'l', status: 'SCHEDULED', startAt: Date.now() + 60000 };
  await write('create', input);
  assert.equal(db['website_leads/l'].status, 'ASSIGNED');
  assert.ok(!u.isBusy);
  await assert.rejects(write('create', { ...input, id: 'B' }), /already assigned/);
  await assert.rejects(write('start', input), /scheduled/);
  db['manual_assignments/A'].startAt = Date.now() - 1000;
  await write('start', input);
  assert.equal(u.isBusy, true);
  await write('end', input);
  assert.equal(u.isBusy, false);
  assert.equal(localJobTime(new Date(2026, 6, 1, 15, 44)), '2026-07-01T15:44');
});
