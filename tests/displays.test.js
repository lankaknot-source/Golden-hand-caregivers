const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { attachDisplays } = require('../electron/displays');
const { makeBoardData, matchesPerson } = require('../electron/board-data');

test('search handles case, Sinhala, phone separators, NIC and session reference', () => {
  const person = { name: 'Nimal නිමල්', phone: '077 111-2222', nic: '123456V' };
  for (const query of ['NIM', 'නිම', '077111', '123456v', 'cg-1'])
    assert.ok(matchesPerson(person, query, 'CG-1'));
  assert.equal(matchesPerson(person, 'absent'), false);
});

test('wall data uses live positions, anonymous IDs, Sri Lanka dates and correct staff totals', () => {
  const model = makeBoardData({
    getUserDistrict: (u) => u?.district,
    isNurseProfile: (u) => u.role === 'NURSE',
    isApprovedStaff: (u) => u.approved,
  });
  const users = {
    privateUid: {
      id: 'privateUid',
      name: 'Private Name',
      phone: '0774567890',
      role: 'CAREGIVER',
      approved: true,
      locationLat: 1,
      locationLng: 2,
    },
    nurse: { id: 'nurse', role: 'NURSE', approved: true },
    client: { id: 'client', role: 'CLIENT', district: 'Colombo' },
    pending: { id: 'pending', role: 'CAREGIVER', locationLat: 6, locationLng: 80 },
  };
  const now = Date.parse('2026-12-05T19:00Z');
  const jobs = [
    { id: 'job-private', status: 'ACCEPTED', caregiverId: 'privateUid', clientId: 'client' },
    { id: 'today', status: 'COMPLETED', completedAt: { seconds: (now - 60000) / 1000 } },
    { id: 'yesterday', status: 'COMPLETED', completedAt: now - 3600000 },
  ];
  const { map, operations } = model.build(
    users,
    jobs,
    { privateUid: { latitude: 7, longitude: 81 } },
    'privateUid',
    2,
    now,
  );
  assert.deepEqual(map.points, [
    { id: 'CG-001', kind: 'duty', pos: [81, 7], selected: true, status: 'On duty' },
  ]);
  assert.equal(map.alerts, 2);
  assert.equal(operations.completed, 1);
  assert.equal(operations.active[0].area, 'Colombo');
  assert.equal(operations.active[0].staff, map.points[0].id);
  assert.equal(operations.free, 1);
  assert.equal(operations.duty, 1);
  assert.doesNotMatch(JSON.stringify({ map, operations }), /private|0774567890/i);
  assert.equal(model.coords({ locationLat: null, locationLng: 5 }, {}), undefined);
});

function displayFixture() {
  const windows = [];
  const handlers = {};
  const ipcMain = Object.assign(new EventEmitter(), {
    handle: (key, fn) => (handlers[key] = fn),
    removeHandler: (key) => delete handlers[key],
  });
  class Window extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = Object.assign(new EventEmitter(), {
        mainFrame: {},
        isDestroyed: () => false,
        send: (channel, data) => {
          this.sent = [channel, data];
        },
        setWindowOpenHandler: () => {},
      });
      windows.push(this);
    }
    getBounds() {
      return { x: 0 };
    }
    setFullScreen(enabled) {
      this.full = enabled;
    }
    showInactive() {}
    show() {
      this.shown = true;
    }
    focus() {
      this.focused = true;
    }
    close() {
      this.destroy();
    }
    isDestroyed() {
      return this.dead;
    }
    destroy() {
      this.dead = true;
      this.emit('closed');
    }
    async loadFile(file, { hash }) {
      this.hash = hash;
      this.emit('ready-to-show');
    }
  }
  const main = new Window();
  const displays = [0, -1920, 1920].map((x, id) => ({
    id,
    bounds: { x },
    size: { width: 1920, height: 1080 },
  }));
  const screen = Object.assign(new EventEmitter(), {
    getDisplayMatching: () => displays[0],
    getAllDisplays: () => displays,
  });
  attachDisplays(main, { screen, ipcMain, BrowserWindow: Window });
  const sender = main.webContents;
  const event = { sender, senderFrame: sender.mainFrame };
  const set = (selection) => handlers['screens:set'](event, selection);
  return { main, sender, event, set, windows, displays, screen, ipcMain, handlers };
}

test('separate monitors, restricted IPC, disconnect, stop, reload and shutdown', () => {
  const { main, sender, event, set, windows, displays, screen, ipcMain, handlers } = displayFixture();
  assert.throws(() => set({ map: 0 }));
  assert.throws(() => set({ map: 1, operations: 1 }));
  assert.throws(() => handlers['screens:set']({ sender, senderFrame: {} }, { map: 1 }));
  set({ map: 1, operations: 2 });
  const [, left, right] = windows;
  assert.equal(left.options.x, -1920);
  assert.equal(right.options.x, 1920);
  assert.ok(left.full && right.full);
  ipcMain.emit('screens:data', event, 'map', { points: [] });
  assert.deepEqual(left.sent, ['wall:data', { points: [] }]);
  assert.equal(right.sent, undefined);
  displays.pop();
  screen.emit('display-removed');
  assert.ok(right.dead && !left.dead);
  set({});
  assert.ok(left.dead);
  set({ map: 1 });
  sender.emit('did-start-loading');
  assert.ok(windows.at(-1).dead);
  set({ operations: 1 });
  main.destroy();
  assert.ok(windows.at(-1).dead);
  assert.deepEqual(handlers, {});
});

test('one monitor can open the local board, receive alerts and exit without LAN or a second display', async () => {
  const { main, sender, event, set, windows, displays, screen, ipcMain, handlers } = displayFixture();
  displays.splice(1);
  const open = handlers['screens:here'];
  await assert.rejects(open({ sender, senderFrame: {} }), /Only the dashboard/);
  const [device] = await open(event);
  assert.equal(device.main, true);
  assert.equal(device.view, 'operations');
  const board = windows.at(-1);
  assert.equal(board.hash, 'here');
  assert.equal(board.options.x, 0);
  assert.equal(board.options.parent, main);
  assert.ok(board.full && board.shown && board.options.modal);
  assert.ok(board.options.webPreferences.sandbox && !board.options.webPreferences.nodeIntegration);
  await open(event);
  assert.equal(windows.length, 2);
  assert.ok(board.focused);
  screen.emit('display-metrics-changed');
  assert.ok(!board.dead);
  ipcMain.emit('screens:data', event, 'map', { points: [{}] });
  ipcMain.emit('screens:data', event, 'here', { invalid: true });
  ipcMain.emit('screens:data', { sender, senderFrame: {} }, 'operations', { invalid: true });
  assert.equal(board.sent, undefined);
  for (const payload of [{ active: [], free: 8 }, { alert: { title: 'New booking' } }]) {
    ipcMain.emit('screens:data', event, 'operations', payload);
    assert.deepEqual(board.sent, ['wall:data', payload]);
  }
  board.webContents.emit('before-input-event', {}, { key: 'Escape' });
  assert.ok(board.dead && !main.dead);
  assert.equal(handlers['screens:list'](event)[0].view, undefined);
  await open(event);
  set({});
  assert.ok(windows.at(-1).dead);
  await open(event);
  sender.emit('did-start-loading');
  assert.ok(windows.at(-1).dead);
  await open(event);
  main.destroy();
  assert.ok(windows.at(-1).dead);
  assert.deepEqual(handlers, {});
});

test('opening Live Operations here preserves any existing HDMI screens', async () => {
  const { set, event, handlers, windows, ipcMain, screen, displays } = displayFixture();
  set({ map: 1, operations: 2 });
  await handlers['screens:here'](event);
  const [, map, external, local] = windows;
  const snapshot = { active: [{ id: 'MA-001' }] };
  ipcMain.emit('screens:data', event, 'operations', snapshot);
  assert.deepEqual(external.sent, local.sent);
  assert.equal(map.sent, undefined);
  displays.pop();
  screen.emit('display-removed');
  assert.ok(external.dead && !local.dead && !map.dead);
  local.close();
  assert.equal(handlers['screens:list'](event).find((d) => d.id === 1).view, 'map');
});
