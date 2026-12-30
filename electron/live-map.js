const colors = { free: '#3dffae', duty: '#ffb326', nurse: '#60cbff', client: '#cf9cff' };
const major = ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]];
const layer = (id, sourceLayer, type, paint, extra = {}) => ({
  id,
  source: 'city',
  'source-layer': sourceLayer,
  type,
  paint,
  ...extra,
});
const style = {
  version: 8,
  sources: {
    city: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution:
        '<a href="https://openfreemap.org/">OpenFreeMap</a> · OpenMapTiles · © OpenStreetMap contributors',
    },
  },
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  light: { anchor: 'viewport', color: '#bdeaff', intensity: 0.62, position: [1.3, 215, 35] },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#0b2438' } },
    layer('parks', 'park', 'fill', { 'fill-color': '#104238' }),
    layer('water', 'water', 'fill', { 'fill-color': '#031528', 'fill-outline-color': '#2b96ab' }),
    layer(
      'glow',
      'transportation',
      'line',
      { 'line-color': '#ff9528', 'line-opacity': 0.4, 'line-width': 9, 'line-blur': 6 },
      { filter: major, minzoom: 11 },
    ),
    layer(
      'roads',
      'transportation',
      'line',
      {
        'line-color': ['case', major, '#ffca74', '#4281a0'],
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          7,
          0.25,
          13,
          ['case', major, 1.8, 0.6],
          17,
          ['case', major, 5, 2],
        ],
      },
      { filter: ['==', ['geometry-type'], 'LineString'] },
    ),
    layer(
      'towers',
      'building',
      'fill-extrusion',
      {
        'fill-extrusion-color': [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'render_height'], 6],
          0,
          '#184260',
          30,
          '#2884aa',
          120,
          '#58c7ce',
        ],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.94,
      },
      { minzoom: 13 },
    ),
    layer(
      'locations',
      'place',
      'symbol',
      { 'text-color': '#ecfaff', 'text-halo-color': '#041327', 'text-halo-width': 2 },
      {
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
          'text-transform': 'uppercase',
          'text-font': ['Noto Sans Regular'],
          'text-size': 15,
          'text-letter-spacing': 0.12,
          'text-padding': 20,
        },
      },
    ),
  ],
};
function notice(message) {
  $('#notice').hidden = !message;
  $('#notice').textContent = message;
}
function run() {
  const map = new maplibregl.Map({
    container: 'map',
    style,
    center: [79.856, 6.926],
    zoom: 14.3,
    pitch: 54,
    bearing: -14,
    maxPitch: 70,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));
  map.addControl(new maplibregl.ScaleControl());
  map.on('error', (e) => {
    console.warn(e.error.message);
    if (!e.tile && !map.isSourceLoaded('city')) notice('Map unavailable · Check your connection');
  });
  const markers = new Map();
  let lastSelection,
    first = true;
  function fit(points) {
    if (!points.length) return;
    const bounds = new maplibregl.LngLatBounds();
    points.forEach((p) => bounds.extend(p.pos));
    map.fitBounds(bounds, { padding: 125, maxZoom: 15, pitch: 48, duration: 1300 });
  }
  let chosen,
    version,
    laptopFocus,
    tour = true,
    tourTimer;
  const card = $('#staff-card');
  const candidates = () => latest.points.filter((p) => p.kind !== 'client');
  function rotate(step = 1) {
    tourTimer = null;
    const list = candidates();
    if (!list.length) return;
    const index = list.findIndex((p) => p.id === chosen);
    chosen = list[index < 0 ? 0 : (index + step + list.length) % list.length].id;
    renderMap(latest);
    if (tour) schedule();
  }
  function schedule() {
    clearTimeout(tourTimer);
    if (tour && candidates().length) tourTimer = setTimeout(() => rotate(1), 10000);
  }
  function toggle(enabled) {
    tour = enabled;
    $('#pause-tour').textContent = tour ? 'Pause tour' : 'Resume tour';
    schedule();
  }
  $('#next-staff').onclick = () => {
    toggle(false);
    rotate(1);
  };
  $('#prev-staff').onclick = () => {
    toggle(false);
    rotate(-1);
  };
  $('#pause-tour').onclick = () => toggle(!tour);
  $('#start-tour').onclick = () => {
    toggle(true);
    rotate();
  };
  $('#close-staff').onclick = () => {
    toggle(false);
    chosen = null;
    renderMap(latest);
  };
  map.on('dragstart', () => toggle(false));
  function showStaff(p, info) {
    card.hidden = !p || p.kind === 'client';
    $('#start-tour').hidden = !card.hidden || !candidates().length;
    if (card.hidden) return;
    card.style.setProperty('--accent', colors[p.kind]);
    $('#staff-label').textContent = (info.role || 'Staff').toUpperCase() + '   /   ' + p.id;
    $('#staff-code').textContent = info.name || p.id;
    $('#staff-status').textContent = '●  ' + p.status;
    const fields = $('#staff-fields');
    fields.replaceChildren();
    const site = $('#staff-place');
    const place = info.place;
    site.hidden = !place;
    if (place) {
      $('#place-label').textContent = place.label + (place.meters ? ' · ~' + place.meters + ' m' : '');
      $('#place-name').textContent = place.name;
    }
    const time = info.updated
      ? new Date(info.updated).toLocaleString('en-GB', {
          timeZone: 'Asia/Colombo',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : 'Time unknown';
    for (const [label, value] of [
      ['District', info.district || '—'],
      ['Assignment', info.job ? info.job + ' · ' + info.jobStatus : '—'],
      ['Location', info.shared ? 'Shared GPS' : 'Saved position'],
      ['Last update', time],
    ])
      fields.append(node('dt', label), node('dd', value));
  }
  renderMap = ({ points, free, duty, nurses, alerts, staff = {}, selectionVersion }) => {
    const laptop = points.find((p) => p.selected)?.id;
    if (laptop !== laptopFocus || (version !== undefined && version !== selectionVersion)) {
      chosen = laptop;
      toggle(false);
    }
    laptopFocus = laptop;
    version = selectionVersion;
    if (chosen && !points.some((p) => p.id === chosen)) chosen = null;
    if (tour && !chosen && !tourTimer) schedule();
    const selected = points.find((p) => p.id === chosen);
    showStaff(selected, staff[chosen] || {});
    const current = new Set(points.map((p) => p.id));
    for (const [id, marker] of markers) {
      if (!current.has(id)) {
        marker.remove();
        markers.delete(id);
      }
    }
    for (const p of points) {
      let marker = markers.get(p.id);
      if (!marker) {
        const element = node('button', '');
        element.append(node('i', ''));
        marker = new maplibregl.Marker({ element, anchor: 'bottom', occludedOpacity: 1 })
          .setLngLat(p.pos)
          .addTo(map);
        element.onclick = () => {
          toggle(false);
          chosen = p.id;
          renderMap(latest);
        };
        markers.set(p.id, marker);
      }
      marker.setLngLat(p.pos);
      const el = marker.getElement();
      el.className = 'maplibregl-marker pin ' + p.kind + (p.id === chosen ? ' selected' : '');
      el.style.setProperty('--pin', colors[p.kind]);
      el.title = p.id + ' · ' + p.status;
      el.querySelector('span')?.remove();
      if (p.id === chosen) {
        const label = node('span', '');
        label.append(node('b', p.id), p.status);
        el.append(label);
      }
    }

    if (selected) {
      if (selected.id !== lastSelection) {
        map.flyTo({ center: selected.pos, zoom: 15.8, pitch: 56, duration: 1600 });
      } else if (!map.isMoving() && map.getCenter().distanceTo(selected.pos) > 10)
        map.easeTo({ center: selected.pos, duration: 650 });
    } else if (first || lastSelection) fit(points);
    if (points.length) first = false;
    lastSelection = selected?.id;
    $('#legend').replaceChildren();
    for (const [shape, text, count, c] of [
      ['', 'Available', free, colors.free],
      ['⬢', 'On duty', duty, colors.duty],
      ['✚', 'Nurses', nurses, colors.nurse],
      ['●', 'Clients', points.filter((p) => p.kind === 'client').length, colors.client],
      ['⚠', 'Alerts', alerts, '#ff7967'],
    ]) {
      const el = node('div', ''),
        icon = node('b', shape);
      if (!shape) icon.className = 'caregiver-symbol';
      icon.style.color = c;
      el.append(icon, text + '  ' + count);
      $('#legend').append(el);
    }
    if (!points.length) notice('Waiting for shared locations');
    else if (map.isStyleLoaded()) notice('');
  };
  map.on('load', () => {
    if (latest?.points.length) notice('');
  });
  if (latest) renderMap(latest);
}
try {
  run();
} catch (e) {
  console.error(e);
  notice('3D unavailable · Enable graphics acceleration or use the laptop map');
}
