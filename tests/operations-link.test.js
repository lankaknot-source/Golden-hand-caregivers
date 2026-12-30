const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { setTimeout: wait } = require('node:timers/promises');
const { privateAddress, operationsOnly, createHost, createReceiver } = require('../electron/operations-link');
const loop = '127.0.0.1';
const assignment = { id: 'MA-002', status: 'In progress', staff: 'CG-003', area: 'Colombo' };
const snapshot = {
  active: [assignment],
  activity: [],
  online: true,
  loading: false,
  free: 5,
  duty: 7,
  completed: 2,
};
async function until(condition) {
  for (let i = 0; i < 400; i++) {
    if (condition()) return;
    await wait(15);
  }
  assert.fail('Timed out waiting for ' + condition);
}

test('Only private LAN IPv4 addresses are accepted at the display boundary', () => {
  for (const a of ['10.1.2.3', '192.168.1.40', '172.16.0.19', '172.31.255.15']) assert.ok(privateAddress(a));
  for (const a of [
    '0.0.0.0',
    '8.8.8.8',
    'example.org',
    '192.168.1.5:42',
    '172.32.1.3',
    '172.15.0.1',
    '169.254.1.2',
    loop,
    null,
    {},
    '::1',
  ])
    assert.equal(privateAddress(a), false);
});
test('Wire format allows anonymous operations fields and known alert text only', () => {
  const data = operationsOnly({
    ...snapshot,
    points: [{ pos: [12, 35] }],
    name: 'Secret',
    active: [{ ...assignment, phone: '123', name: 'Secret' }],
  });
  assert.deepEqual(data, snapshot);
  assert.equal(operationsOnly({ points: [] }), undefined);
  assert.equal(operationsOnly({ alert: { title: 'Client name' } }), undefined);
  const clean = operationsOnly({ alert: { title: 'New booking × 3', body: 'Secret', at: 100 } });
  assert.deepEqual(clean.alert, {
    title: 'New booking × 3',
    body: 'Open Manage Bookings to review the job.',
    urgent: true,
    at: 100,
  });
  assert.deepEqual(
    operationsOnly({
      ...snapshot,
      active: [{ id: 'name', area: '45 Road', staff: 'Name', status: 'private' }],
    }).active[0],
    { id: '—', area: '—', staff: '—', status: '—' },
  );
});
async function pair(t) {
  const ctx = { received: [] };
  ctx.host = createHost((state) => (ctx.laptop = state));
  ctx.pc = createReceiver(
    (state) => (ctx.monitor = state),
    (data) => ctx.received.push(data),
  );
  t.after(() => {
    ctx.pc.clear();
    ctx.host.stop();
  });
  await ctx.host.start(loop, 0);
  await until(() => ctx.laptop.phase === 'waiting');
  ctx.port = ctx.laptop.port;
  return ctx;
}
test('Direct TLS display needs approval, rejects additional PCs and clears on stop', async (t) => {
  const c = await pair(t);
  c.pc.join(loop, c.port);
  await until(() => c.monitor.phase === 'confirm' && c.laptop.phase === 'confirm');
  assert.match(c.monitor.code, /^[A-F\d]{4} [A-F\d]{4}$/);
  assert.equal(c.monitor.code, c.laptop.code);
  c.host.approve('wrong');
  c.host.publish(snapshot);
  assert.equal(c.laptop.phase, 'confirm');
  c.host.deny(c.monitor.code);
  await until(() => c.monitor.phase === 'stopped' && c.laptop.phase === 'waiting');
  assert.deepEqual(c.received, []);
  c.pc.join(loop, c.port);
  await until(() => c.monitor.phase === 'confirm' && c.laptop.phase === 'confirm');
  c.host.approve(c.monitor.code);
  await until(() => c.monitor.phase === 'syncing');
  let phase;
  const second = createReceiver(
    (s) => (phase = s.phase),
    () => assert.fail(),
  );
  t.after(() => second.clear());
  second.join(loop, c.port);
  await until(() => phase === 'busy');
  c.host.publish(snapshot);
  c.host.publish({ alert: { title: 'New website lead', at: 1 } });
  await until(() => c.received.length === 2);
  assert.deepEqual(c.received[0], snapshot);
  assert.equal(c.received[1].alert.title, 'New website lead');
  c.host.stop();
  await until(() => c.monitor.phase === 'stopped');
});
test('A broken connection reconnects to the same sharing session and Esc releases it', async (t) => {
  const c = await pair(t);
  let breakLink;
  const proxy = net.createServer((client) => {
    const upstream = net.connect(c.port, loop);
    breakLink = () => {
      client.destroy();
      upstream.destroy();
    };
    for (const s of [client, upstream]) s.on('error', () => s.destroy());
    client.pipe(upstream).pipe(client);
  });
  await new Promise((resolve) => proxy.listen(0, loop, resolve));
  t.after(() => {
    breakLink?.();
    proxy.close();
  });
  c.pc.join(loop, proxy.address().port);
  await until(() => c.monitor.phase === 'confirm');
  c.host.approve(c.monitor.code);
  await until(() => c.monitor.phase === 'syncing');
  breakLink();
  await until(() => c.monitor.phase === 'reconnecting');
  await until(() => c.monitor.phase === 'syncing' && c.laptop.phase === 'live');
  c.host.publish(snapshot);
  await until(() => c.received.length === 1);
  c.pc.clear();
  await until(() => c.laptop.phase === 'waiting');
});

test('A restarted laptop cannot silently resume with a different certificate', async (t) => {
  const c = await pair(t);
  const other = await pair(t);
  let target = c.port,
    drop;
  const proxy = net.createServer((client) => {
    const upstream = net.connect(target, loop);
    drop = () => {
      client.destroy();
      upstream.destroy();
    };
    for (const s of [client, upstream]) s.on('error', () => s.destroy());
    client.pipe(upstream).pipe(client);
  });
  await new Promise((resolve) => proxy.listen(0, loop, resolve));
  t.after(() => {
    drop?.();
    proxy.close();
  });
  c.pc.join(loop, proxy.address().port);
  await until(() => c.monitor.phase === 'confirm');
  c.host.approve(c.monitor.code);
  await until(() => c.monitor.phase === 'syncing');
  target = other.port;
  drop();
  await until(() => c.monitor.phase === 'stopped');
  assert.equal(other.laptop.phase, 'waiting');
  assert.deepEqual(c.received, []);
});
