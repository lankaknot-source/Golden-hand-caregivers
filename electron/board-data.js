// Only session-local references and operational fields cross into the wall windows.
function makeBoardData({ isNurseProfile, isApprovedStaff, getUserDistrict }) {
  const aliases = new Map();
  const counters = {};
  function code(prefix, id) {
    if (!id) return '—';
    const key = prefix + ':' + id;
    if (!aliases.has(key)) {
      counters[prefix] = (counters[prefix] || 0) + 1;
      aliases.set(key, prefix + '-' + String(counters[prefix]).padStart(3, '0'));
    }
    return aliases.get(key);
  }
  function staffCode(user) {
    return user ? code(isNurseProfile(user) ? 'NU' : user.role === 'CLIENT' ? 'CL' : 'CG', user.id) : '—';
  }
  function coords(user, locations) {
    const pos = locations[user.id] || {};
    const lat = pos.lat ?? pos.latitude ?? user.locationLat;
    const lng = pos.lng ?? pos.longitude ?? user.locationLng;
    if (![lat, lng].every((v) => v != null && String(v).trim() && Number.isFinite(+v))) return;
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (+lat || +lng)) return [+lng, +lat];
  }
  function time(t) {
    if (t?.seconds) return t.seconds * 1000;
    return Number(t) || Date.parse(t) || 0;
  }
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
  function build(users, jobs, locations, focus, alerts, now = Date.now(), showNames = false) {
    const active = [],
      activity = [],
      points = [],
      busy = new Set();
    let completed = 0,
      free = 0,
      duty = 0,
      nurses = 0;
    const today = day.format(now);
    const assignments = new Map();
    const staff = {};
    for (const b of jobs) {
      const status = {
        IN_PROGRESS: 'In progress',
        ACTIVE: 'In progress',
        ACCEPTED: 'Accepted',
        PENDING: 'Awaiting',
        BROADCASTED: 'Awaiting',
        COMPLETED: 'Completed',
        CANCELLED: 'Cancelled',
      }[b.status];
      if (!status) continue;
      const at = time(
        b.endedAt ||
          b.completedAt ||
          b.updatedAt ||
          b.acceptedAt ||
          b.requestedTime ||
          b.createdAt ||
          b.startAt,
      );
      const id = code(b.manual ? 'MA' : 'BK', b.id);
      const person = users[b.caregiverId];
      if (status === 'Completed' && day.format(time(b.endedAt || b.completedAt || b.updatedAt)) === today)
        completed++;
      if (at && at <= now) activity.push({ id, status, at });
      if (['Cancelled', 'Completed'].includes(status)) continue;
      if (b.caregiverId && status !== 'Awaiting') {
        busy.add(b.caregiverId);
        assignments.set(b.caregiverId, { job: id, jobStatus: status });
      }
      active.push({
        id,
        status,
        at,
        staff: staffCode(person),
        area: getUserDistrict(b) || getUserDistrict(users[b.clientId]) || '—',
      });
    }
    for (const u of Object.values(users)) {
      if (!['CLIENT', 'CAREGIVER', 'NURSE'].includes(u.role) || u.deleted) continue;
      const client = u.role === 'CLIENT',
        nurse = isNurseProfile(u);
      const assigned = !!u.isBusy || busy.has(u.id);
      if (!client && !assigned && !isApprovedStaff(u)) continue;
      if (!client) {
        if (assigned) duty++;
        else free++;
        if (nurse) nurses++;
      }
      const pos = coords(u, locations);
      if (pos && !client) {
        const loc = locations[u.id];
        staff[staffCode(u)] = {
          role: nurse ? 'Nurse' : 'Caregiver',
          district: getUserDistrict(u) || '—',
          ...(showNames && u.name ? { name: String(u.name).slice(0, 65) } : {}),
          ...assignments.get(u.id),
          shared: Boolean(loc),
          updated: time(
            loc?.updatedAt || loc?.timestamp || loc?.lastUpdatedAt || loc?.lastUpdated || u.locationUpdatedAt,
          ),
        };
      }
      if (pos)
        points.push({
          id: staffCode(u),
          pos,
          kind: client ? 'client' : nurse ? 'nurse' : assigned ? 'duty' : 'free',
          status: client ? 'Client' : assigned ? 'On duty' : 'Available',
          selected: u.id === focus,
        });
    }
    const recent = (a, b) => b.at - a.at;
    return {
      map: { points, free, duty, nurses, alerts, staff },
      operations: {
        active: active.sort(recent),
        completed,
        free,
        duty,
        activity: activity.sort(recent).slice(0, 3),
      },
    };
  }
  return { build, staffCode, coords };
}
function matchesPerson(user, query, alias = '') {
  const text = [
    user.name,
    user.fullName,
    user.phone,
    user.phoneNumber,
    user.mobile,
    user.email,
    user.nic,
    user.nicNumber,
    user.id,
    alias,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every(
      (part) =>
        text.includes(part) ||
        (/^\d+$/.test(part) &&
          [user.phone, user.mobile, user.phoneNumber].some((v) =>
            String(v).replace(/\D/g, '').includes(part),
          )),
    );
}
if (typeof module !== 'undefined') module.exports = { makeBoardData, matchesPerson };
