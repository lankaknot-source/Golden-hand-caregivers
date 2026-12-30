const $ = (s) => document.querySelector(s);
const isMap = location.hash === '#map';
if (location.hash === '#here') {
  const exit = document.createElement('button');
  exit.id = 'exit-here';
  exit.textContent = 'Exit full screen · Esc';
  exit.onclick = () => window.close();
  $('header').insertBefore(exit, $('#signal'));
}
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', timeStyle: 'medium' });
let latest,
  received = 0,
  page = 0;
function tick() {
  $('time').textContent = clock.format(Date.now()) + ' SLST';
  const status =
    !navigator.onLine || latest?.online === false
      ? 'Offline'
      : !latest
        ? $('#signal').dataset.phase || 'Connecting'
        : Date.now() - received > 35000
          ? 'Delayed'
          : latest.loading
            ? 'Syncing'
            : '● LIVE';
  $('#signal').textContent = status;
  $('#signal').classList.toggle('live', status === '● LIVE');
}
tick();
setInterval(tick, 1000);
function node(type, text, cls = '') {
  const el = document.createElement(type);
  el.textContent = text;
  el.className = cls;
  return el;
}
function renderOps({ active, activity, free, duty, completed }) {
  const values = ['In progress', 'Accepted', 'Awaiting'].map(
    (key) => active.filter((b) => b.status === key).length,
  );
  values.push(completed);
  document
    .querySelectorAll('article b')
    .forEach((el, i) => (el.textContent = String(values[i]).padStart(2, '0')));
  const total = free + duty;
  $('#free').textContent = free;
  $('#duty').textContent = duty;
  $('#ring b').textContent = total;
  $('#ring').style.background = total
    ? 'conic-gradient(#46f4ad ' + (free * 100) / total + '%,#ffb534 0)'
    : '';
  const pages = Math.max(1, Math.ceil(active.length / 6));
  page %= pages;
  $('#page').textContent = pages > 1 ? page + 1 + ' / ' + pages : '';
  $('tbody').replaceChildren();
  for (const job of active.slice(page * 6, page * 6 + 6)) {
    const row = node('tr', '');
    row.append(node('td', job.id), node('td', job.staff), node('td', job.area));
    const cell = node('td', '');
    cell.append(
      node('span', job.status, { Accepted: 'blue', Awaiting: 'gold', 'In progress': 'cyan' }[job.status]),
    );
    row.append(cell);
    $('tbody').append(row);
  }
  if (!active.length) $('#page').textContent = 'No active bookings';
  $('#events').replaceChildren();
  for (const item of activity) {
    const line = node('div', '');
    line.append(node('span', clock.format(item.at)), item.id + ' · ' + item.status);
    $('#events').append(line);
  }
  if (!activity.length) $('#events').textContent = 'No recent activity';
}
let renderMap;
if (isMap) {
  document.title = 'Golden Hand · Live Map';
  $('#title').textContent = 'Live Map';
  $('#map').hidden = $('#legend').hidden = false;
  const script = node('script', '');
  script.src = '../node_modules/maplibre-gl/dist/maplibre-gl.js';
  script.onload = () => {
    const controller = node('script', '');
    controller.src = 'live-map.js';
    document.body.append(controller);
  };
  document.body.append(script);
} else {
  $('#operations').hidden = !!window.receiver;
  setInterval(() => {
    if (latest) {
      page++;
      renderOps(latest);
    }
  }, 10000);
}
const queue = [];
let alertTimeout;
function resetReceiver() {
  latest = null;
  page = 0;
  queue.length = 0;
  clearTimeout(alertTimeout);
  $('#wall-alert').hidden = $('#operations').hidden = true;
  $('tbody').replaceChildren();
  $('#events').replaceChildren();
  tick();
}
function showAlert() {
  const banner = $('#wall-alert');
  if (!queue.length) {
    banner.hidden = true;
    return;
  }
  const alert = queue.shift();
  banner.classList.toggle('urgent', alert.urgent);
  $('#alert-time').textContent = 'GOLDEN HAND   /   ' + clock.format(alert.at);
  $('#alert-title').textContent = alert.title;
  $('#alert-body').textContent = alert.body;
  banner.hidden = false;
  banner.getAnimations({ subtree: true }).forEach((a) => {
    a.cancel();
    a.play();
  });
  alertTimeout = setTimeout(showAlert, 6000);
}
window.wall.subscribe((snapshot) => {
  if (window.receiver) receiverUpdate(snapshot);
  if (snapshot.alert) {
    if (!isMap) {
      if (queue.length >= 10) queue.shift();
      queue.push(snapshot.alert);
      if ($('#wall-alert').hidden) showAlert();
    }
    return;
  }
  received = Date.now();
  latest = snapshot;
  tick();
  if (isMap) renderMap?.(snapshot);
  else renderOps(snapshot);
});
