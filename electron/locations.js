// Shared by the dashboard and the wall data builder. All positions are complete
// pairs, with times in epoch milliseconds. Zero time means the sender omitted it.
const liveGPS = (() => {
  const findPlace = typeof module !== 'undefined' ? require('./places').lookupPlace : lookupPlace;
  function timestamp(value) {
    let ms;
    if (typeof value?.toMillis === 'function') ms = value.toMillis();
    else if (value instanceof Date) ms = value.getTime();
    else if (value?.seconds != null || value?._seconds != null) {
      ms =
        Number(value.seconds ?? value._seconds) * 1000 +
        Number(value.nanoseconds ?? value._nanoseconds ?? 0) / 1e6;
    } else if (typeof value === 'string' || typeof value === 'number') {
      ms = Number(value);
      if (!Number.isFinite(ms)) ms = Date.parse(value);
      else if (ms < 1e11) ms *= 1000;
      else if (ms >= 1e15) ms /= 1000;
    }
    return Number.isFinite(ms) && ms > 0 && ms <= 8640000000000000 ? ms : 0;
  }

  function read(raw) {
    if (!raw) return;
    const lat = raw.lat ?? raw.latitude ?? raw.locationLat;
    const lng = raw.lng ?? raw.longitude ?? raw.lon ?? raw.locationLng;
    if (
      ![lat, lng].every(
        (v) =>
          (typeof v === 'number' || typeof v === 'string') && String(v).trim() && Number.isFinite(Number(v)),
      )
    )
      return;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (+lat === 0 && +lng === 0)) return;
    const updatedAt =
      timestamp(raw.updatedAt) ||
      timestamp(raw.timestamp) ||
      timestamp(raw.lastUpdatedAt) ||
      timestamp(raw.lastUpdated) ||
      timestamp(raw.locationUpdatedAt) ||
      timestamp(raw.time);
    return { lat: +lat, lng: +lng, updatedAt };
  }

  // A full snapshot for another person must not change the winner for this one.
  // When timestamps tie (including two unknowns), prefer the last changed fix.
  function createFeed() {
    const sources = new Map();
    let order = 0;
    return function replace(source, records) {
      const prior = sources.get(source);
      const next = new Map();
      for (const [id, raw] of Object.entries(records || {})) {
        const fix = read(raw);
        if (!fix) continue;
        const old = prior?.get(id);
        const unchanged =
          old && old.lat === fix.lat && old.lng === fix.lng && old.updatedAt === fix.updatedAt;
        const late = old && fix.updatedAt && fix.updatedAt < old.updatedAt;
        next.set(id, unchanged || late ? old : { ...fix, order: ++order });
      }
      sources.set(source, next);
      const winners = Object.create(null);
      for (const feed of sources.values()) {
        for (const [id, fix] of feed) {
          const best = winners[id];
          if (
            !best ||
            fix.updatedAt > best.updatedAt ||
            (fix.updatedAt === best.updatedAt && fix.order > best.order)
          )
            winners[id] = fix;
        }
      }
      return winners;
    };
  }

  function apply(user, live) {
    const fix = live || user._savedPosition;
    user.locationLat = fix?.lat;
    user.locationLng = fix?.lng;
    user.locationUpdatedAt = fix?.updatedAt || 0;
    user._mapPlace =
      fix && ['CAREGIVER', 'NURSE'].includes(user.role) ? findPlace(fix.lat, fix.lng) : undefined;
    return user;
  }
  function profile(raw, id, live) {
    const saved = read({ lat: raw.locationLat, lng: raw.locationLng, updatedAt: raw.locationUpdatedAt });
    return apply({ ...raw, id, _savedPosition: saved }, live);
  }
  return { read, timestamp, createFeed, profile, apply };
})();
if (typeof module !== 'undefined') module.exports = liveGPS;
