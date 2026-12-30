// One approved wall per sharing session. No discovery, cloud relay or persistent secrets.
const tls = require('node:tls');
const { randomBytes } = require('node:crypto');
const { isIPv4 } = require('node:net');
const { networkInterfaces } = require('node:os');
const { alertTypes } = require('./alert-rules');

const PORT = 47831;
const MAX_FRAME = 512 * 1024;
const districts = new Set(
  'Colombo|Gampaha|Kalutara|Kandy|Matale|Nuwara Eliya|Galle|Matara|Hambantota|Jaffna|Kilinochchi|Mannar|Vavuniya|Mullaitivu|Batticaloa|Ampara|Trincomalee|Kurunegala|Puttalam|Anuradhapura|Polonnaruwa|Badulla|Monaragala|Ratnapura|Kegalle'.split(
    '|',
  ),
);
const statuses = new Set(['Accepted', 'Awaiting', 'In progress', 'Completed', 'Cancelled']);
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const timestamp = (n) => (count(n) <= 8640000000000000 ? count(n) : 0);

function privateAddress(address) {
  return (
    typeof address === 'string' &&
    isIPv4(address) &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
  );
}
function interfaces() {
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    entries.filter((d) => !d.internal && privateAddress(d.address)).map(({ address }) => ({ name, address })),
  );
}

// Rebuild the wire format explicitly. Never forward raw records, map objects or arbitrary text.
function operationsOnly(data) {
  if (data?.alert) {
    const match =
      typeof data.alert.title === 'string' && /^(.{1,60}?)( × [1-9]\d{0,7})?$/.exec(data.alert.title);
    const type = match && Object.values(alertTypes).find(([title]) => title === match[1]);
    if (!type) return;
    return { alert: { title: match[0], body: type[1], urgent: !!type[3], at: timestamp(data.alert.at) } };
  }
  if (!Array.isArray(data?.active) || !Array.isArray(data.activity)) return;
  const job = (row) => ({
    id: typeof row?.id === 'string' && /^(BK|MA)-\d{3,10}$/.test(row.id) ? row.id : '—',
    status: statuses.has(row?.status) ? row.status : '—',
  });
  return {
    active: data.active.map((row) => ({
      ...job(row),
      staff: typeof row?.staff === 'string' && /^(CG|NU)-\d{3,10}$/.test(row.staff) ? row.staff : '—',
      area: districts.has(row?.area) ? row.area : '—',
    })),
    activity: data.activity.slice(0, 3).map((row) => ({ ...job(row), at: timestamp(row?.at) })),
    completed: count(data.completed),
    free: count(data.free),
    duty: count(data.duty),
    online: data.online === true,
    loading: data.loading === true,
  };
}

// Bind the human comparison to this exact TLS connection, not a device name or IP.
function comparison(socket) {
  return socket
    .exportKeyingMaterial(4, 'Golden Hand Operations v1')
    .toString('hex')
    .toUpperCase()
    .replace(/^(.{4})/, '$1 ');
}
function send(socket, message) {
  const line = JSON.stringify(message) + '\n';
  if (socket.writableLength + Buffer.byteLength(line) > MAX_FRAME) return socket.destroy();
  socket.write(line);
}
function read(socket, limit, handle) {
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      if (end > limit) return socket.destroy();
      try {
        const msg = JSON.parse(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (!msg || typeof msg !== 'object') return socket.destroy();
        handle(msg);
      } catch {
        return socket.destroy();
      }
      if (socket.destroyed || socket.writableEnded) return;
    }
    if (buffer.length > limit) socket.destroy();
  });
}

function createHost(changed) {
  let pingTimeout,
    resumeTimeout,
    server,
    address,
    pending,
    active,
    ticket,
    generation = 0;
  const sockets = new Set();
  function status(phase, extra = {}) {
    changed({ phase, address, ...extra });
  }
  function stop(phase = 'off') {
    generation++;
    clearTimeout(resumeTimeout);
    clearTimeout(pingTimeout);
    server?.close();
    server = undefined;
    for (const socket of sockets) {
      if ((socket === active || socket === pending) && !socket.writableEnded) {
        socket.setTimeout(2000);
        socket.end('{"type":"stop"}\n');
      } else socket.destroy();
    }
    sockets.clear();
    address = pending = active = ticket = undefined;
    status(phase);
  }
  function approve(code) {
    if (!pending || pending.destroyed || pending.writableEnded || comparison(pending) !== code) return;
    ticket = randomBytes(32).toString('hex');
    connect(pending);
  }
  function connect(socket) {
    pending = undefined;
    clearTimeout(resumeTimeout);
    active = socket;
    socket.setTimeout(0);
    clearTimeout(pingTimeout);
    pingTimeout = setTimeout(() => socket.destroy(), 45000);
    send(socket, { type: 'ready', ticket });
    status('live', { peer: socket.remoteAddress });
  }
  function accept(socket) {
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('close', () => {
      sockets.delete(socket);
      if (socket === active || socket === pending) {
        clearTimeout(pingTimeout);
        pending = active = undefined;
        if (ticket) {
          // Retain the reservation through the PC's automatic retry window.
          resumeTimeout = setTimeout(() => {
            ticket = undefined;
            status('waiting');
          }, 120000);
        }
        status(ticket ? 'reconnecting' : 'waiting');
      }
    });
    let first = true;
    read(socket, 256, (msg) => {
      if (!sockets.has(socket) || socket.writableEnded) return socket.destroy();
      if (!first) {
        if (socket === active && msg.type === 'ping') return pingTimeout.refresh();
        if (socket === active && msg.type === 'leave') {
          ticket = undefined;
          return socket.destroy();
        }
        return socket.destroy();
      }
      first = false;
      if (msg.type !== 'join' || pending) return socket.end('{"type":"busy"}\n');
      if (ticket) {
        if (msg.ticket !== ticket) return socket.end('{"type":"busy"}\n');
        active?.destroy();
        return connect(socket);
      }
      pending = socket;
      socket.setTimeout(90000);
      send(socket, { type: 'compare' });
      status('confirm', { peer: socket.remoteAddress, code: comparison(socket) });
    });
  }
  async function start(ip, port = PORT) {
    if (address) return;
    const id = ++generation;
    address = ip;
    status('starting');
    try {
      const keys = await require('selfsigned').generate(
        [{ name: 'commonName', value: 'Golden Hand Operations' }],
        { keySize: 2048, algorithm: 'sha256' },
      );
      if (id !== generation) return;
      server = tls.createServer(
        { key: keys.private, cert: keys.cert, minVersion: 'TLSv1.3', handshakeTimeout: 5000 },
        (socket) => {
          if (id !== generation) return socket.destroy();
          accept(socket);
        },
      );
      server.maxConnections = 8;
      server.on('error', () => {
        if (id === generation) stop('error');
      });
      server.listen(port, ip, () => {
        if (id === generation) status('waiting', { port: server.address().port });
      });
    } catch {
      if (id === generation) stop('error');
    }
  }
  return {
    start,
    stop,
    approve,
    deny(code) {
      if (pending && !pending.destroyed && !pending.writableEnded && comparison(pending) === code)
        pending.end('{"type":"stop"}\n');
    },
    publish(data) {
      if (!active || active.destroyed || active.writableEnded) return;
      const body = operationsOnly(data);
      if (body) send(active, { type: 'data', body });
    },
  };
}

function createReceiver(changed, paint) {
  let socket,
    ticket,
    pin,
    retry,
    heartbeat,
    watchdog,
    attempts = 0;
  function clear(phase = 'idle') {
    clearTimeout(retry);
    clearInterval(heartbeat);
    clearTimeout(watchdog);
    if (phase === 'idle' && heartbeat && socket?.writable) {
      socket.setTimeout(2000);
      socket.end('{"type":"leave"}\n');
    } else socket?.destroy();
    heartbeat = undefined;
    socket = ticket = pin = undefined;
    attempts = 0;
    changed({ phase });
  }
  function dial(host, port = PORT) {
    changed({ phase: ticket ? 'reconnecting' : 'connecting' });
    // The host has a fresh self-signed certificate. Compare the TLS exporter on
    // first use and verify its exact certificate before sending a resume ticket.
    const s = (socket = tls.connect({ host, port, minVersion: 'TLSv1.3', rejectUnauthorized: false }));
    let ready = false,
      compared = false;
    s.setTimeout(8000, () => s.destroy());
    s.on('error', () => s.destroy());
    s.on('secureConnect', () => {
      if (socket !== s) return;
      const fingerprint = s.getPeerCertificate().fingerprint256;
      if (!fingerprint || (pin && pin !== fingerprint)) return clear('stopped');
      pin = fingerprint;
      send(s, { type: 'join', ticket });
    });
    read(s, MAX_FRAME, (msg) => {
      if (socket !== s) return;
      if (msg.type === 'stop') return clear('stopped');
      if (msg.type === 'busy') return clear('busy');
      if (msg.type === 'compare' && !ticket && !compared) {
        compared = true;
        s.setTimeout(95000);
        return changed({ phase: 'confirm', code: comparison(s) });
      }
      if (
        msg.type === 'ready' &&
        (compared || ticket) &&
        !ready &&
        typeof msg.ticket === 'string' &&
        /^[a-f0-9]{64}$/.test(msg.ticket)
      ) {
        ticket = msg.ticket;
        ready = true;
        attempts = 0;
        s.setTimeout(0);
        watchdog = setTimeout(() => s.destroy(), 40000);
        heartbeat = setInterval(() => send(s, { type: 'ping' }), 10000);
        return changed({ phase: 'syncing' });
      }
      if (!ready || msg.type !== 'data') return s.destroy();
      const data = operationsOnly(msg.body);
      if (!data) return s.destroy();
      if (!data.alert) watchdog.refresh();
      paint(data);
    });
    s.on('close', () => {
      if (socket !== s) return;
      clearInterval(heartbeat);
      heartbeat = undefined;
      clearTimeout(watchdog);
      if (!ticket || ++attempts > 12) return clear('error');
      changed({ phase: 'reconnecting' });
      retry = setTimeout(() => dial(host, port), Math.min(1000 * attempts, 5000));
    });
  }
  return {
    join(host, port) {
      clear();
      dial(host, port);
    },
    clear,
  };
}
module.exports = { privateAddress, interfaces, operationsOnly, createHost, createReceiver };
