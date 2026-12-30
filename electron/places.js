// Local lookup only. The place index stores [longitude, latitude] in 1e-5 degrees.
// A Sri Lanka grid cell is about 1.1 km wide. Boundaries may span multiple cells.
function indexPlaces(records) {
  const cells = new Map();
  const cell = (n) => Math.floor(n / 1000);
  const key = (x, y) => x * 100000 + y;
  for (const row of records) {
    const [x, y, , , rings] = row;
    let left = x,
      right = x,
      bottom = y,
      top = y;
    for (const [a, b] of rings?.[0] || []) {
      left = Math.min(left, a);
      right = Math.max(right, a);
      top = Math.max(top, b);
      bottom = Math.min(bottom, b);
    }
    for (let i = cell(left); i <= cell(right); i++)
      for (let j = cell(bottom); j <= cell(top); j++) {
        const id = key(i, j);
        if (!cells.has(id)) cells.set(id, []);
        cells.get(id).push(row);
      }
  }

  // Ray crossing with holes. Measure proximity to the nearest mapped edge.
  function boundary(rings, x, y, scale) {
    let inside = false;
    let distance = Infinity;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = ring[i],
          [c, d] = ring[j];
        if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside;
        const dx = (c - a) * scale,
          dy = d - b;
        const px = (x - a) * scale,
          py = y - b;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
        distance = Math.min(distance, Math.hypot(px - dx * t, py - dy * t));
      }
    }
    return inside ? 0 : distance * 1.112;
  }

  return function lookup(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const x = lng * 100000,
      y = lat * 100000,
      scale = Math.cos((lat * Math.PI) / 180);
    let nearest, area;
    const seen = new Set();
    for (let i = cell(x) - 1; i <= cell(x) + 1; i++)
      for (let j = cell(y) - 1; j <= cell(y) + 1; j++) {
        for (const row of cells.get(key(i, j)) || []) {
          if (seen.has(row)) continue;
          seen.add(row);
          const [a, b, kind, name, rings] = row;
          const meters = rings ? boundary(rings, x, y, scale) : Math.hypot((a - x) * scale, b - y) * 1.112;
          if (rings && meters === 0) return { label: 'Mapped site', name };
          if (kind === 'place') {
            if (meters <= 1000 && (!area || meters < area.meters)) area = { name, meters };
          } else if (meters <= (kind === 'hospital' ? 200 : 100) && (!nearest || meters < nearest.meters)) {
            nearest = { name, meters };
          }
        }
      }
    if (nearest)
      return { label: 'Near', name: nearest.name, meters: Math.max(1, Math.round(nearest.meters)) };
    if (area) return { label: 'Near', name: area.name, meters: Math.round(area.meters) };
  };
}
const lookupPlace = indexPlaces(typeof module !== 'undefined' ? require('../assets/lk-places.js') : lkPlaces);
if (typeof module !== 'undefined') module.exports = { lookupPlace, indexPlaces };
