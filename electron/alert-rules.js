// The same allowlist is used in the renderer and the Electron notification handler.
// No document text, client names or addresses are included in system notifications.
const alertTypes = {
  job: ['New booking', 'Open Manage Bookings to review the job.', 'bookings', true],
  lead: ['New website lead', 'Review the latest enquiry in Website Leads.', 'webleads'],
  webJob: ['New website booking', 'A client has requested care through the website.', 'webleads', true],
  application: ['Staff application', 'A new staff enquiry is ready to review.', 'webleads'],
  manual: ['New manual job', 'A caregiver assignment has been created.', 'manualjobs', true],
  manualStarted: ['Manual job started', 'A scheduled assignment is now active.', 'manualjobs'],
  manualEnded: ['Manual job closed', 'The assignment has been closed.', 'manualjobs'],
  due: ['Manual job due', 'Check availability and start the scheduled assignment.', 'manualjobs', true],
  started: ['Job started', 'An assignment is now in progress.', 'bookings'],
  completed: ['Job completed', 'A booking has been completed.', 'bookings'],
  accepted: ['Booking accepted', 'A caregiver has accepted a job.', 'bookings'],
  cancelled: ['Booking cancelled', 'Check the latest booking status.', 'bookings'],
  replacement: ['Replacement requested', 'A client needs a replacement caregiver.', 'bookings', true],
  payment: ['Payment slip received', 'A payment is ready to review.', 'bookings'],
  complaint: ['New complaint', 'Review the client report.', 'reports', true],
  area: ['Geofence alert', 'Check the live location and assignment.', 'geofence', true],
  kyc: ['KYC pending', 'An application is ready for verification.', 'verification'],
  leave: ['Leave request', 'A staff member requested leave.', 'leaves'],
  plan: ['New subscription', 'A subscription has been added.', 'special'],
};
function leadMillis(lead) {
  for (const value of [
    lead.timestamp,
    lead.createdAt,
    lead.submittedAt,
    lead.created_at,
    lead.dateSubmitted,
  ]) {
    if (value == null || value === '') continue;
    const sec = value.seconds ?? value._seconds;
    const n =
      typeof value.toMillis === 'function'
        ? value.toMillis()
        : sec != null
          ? Number(sec) * 1000 + Math.floor((value.nanoseconds || 0) / 1e6)
          : typeof value === 'string' && !Number.isFinite(Number(value))
            ? Date.parse(value)
            : Number(value);
    if (Number.isFinite(n) && n > 0 && n <= 8640000000000000) return n < 1e11 ? n * 1000 : n;
  }
  return 0;
}
function newestFirst(a, b) {
  return leadMillis(b) - leadMillis(a) || String(b.id).localeCompare(String(a.id));
}
function incomingEvents(source, d, old) {
  if (source === 'bookings') {
    const events = [];
    if (!old) events.push('job');
    else if (d.status !== old.status) {
      const kind = {
        ACCEPTED: 'accepted',
        IN_PROGRESS: 'started',
        COMPLETED: 'completed',
        CANCELLED: 'cancelled',
        REJECTED: 'cancelled',
      }[d.status];
      if (kind) events.push(kind);
    }
    if (d.replacementRequested && !old?.replacement) events.push('replacement');
    if (d.hasComplaint && !old?.complaint) events.push('complaint');
    if ((d.receiptImageBase64 || d.paymentSlipUrl) && !old?.paid) events.push('payment');
    return events;
  }
  if (source === 'leave') return d.status === 'PENDING' && old?.status !== 'PENDING' ? ['leave'] : [];
  if (source === 'manual' && old && old.status !== d.status) {
    if (d.status === 'ACTIVE') return ['manualStarted'];
    if (d.status === 'COMPLETED') return ['manualEnded'];
  }
  if (old) return [];
  switch (source) {
    case 'leads':
      return [
        ['CLIENT', 'LOCAL_CLIENT', 'TOURIST'].includes(d.type)
          ? 'webJob'
          : ['STAFF', 'STAFF_APPLICATION'].includes(d.type)
            ? 'application'
            : 'lead',
      ];
    case 'kyc':
      return ['NURSE', 'CAREGIVER', 'CLIENT'].includes(d.role) ? ['kyc'] : [];
    case 'alerts':
      return /50|geofence/i.test(d.message || '') ? ['area'] : [];
    case 'manual':
      return ['ACTIVE', 'SCHEDULED'].includes(d.status) ? ['manual'] : [];
    case 'plans':
      return ['plan'];
    default:
      return [];
  }
}
// Keep a compact baseline per query. Ignore local writes and cached snapshots until
// confirmed, including the metadata-only acknowledgement of a local manual job.
function createFeedTracker() {
  const baselines = new Map();
  const recentZones = new Map();
  return function observe(source, snapshot, now = Date.now()) {
    if (snapshot.metadata?.fromCache) return [];
    const before = baselines.get(source);
    const next = new Map();
    const events = [];
    for (const doc of snapshot.docs) {
      const old = before?.get(doc.id);
      if (doc.metadata?.hasPendingWrites) {
        if (old) next.set(doc.id, old);
        continue;
      }
      const d = doc.data();
      next.set(doc.id, {
        status: d.status,
        replacement: !!d.replacementRequested,
        complaint: !!d.hasComplaint,
        paid: !!(d.receiptImageBase64 || d.paymentSlipUrl),
      });
      if (!before) continue;
      for (const kind of incomingEvents(source, d, old)) {
        if (kind === 'area' && d.bookingId) {
          if (now - (recentZones.get(d.bookingId) ?? -Infinity) < 300000) continue;
          recentZones.set(d.bookingId, now);
        }
        events.push(kind);
      }
    }
    baselines.set(source, next);
    return events;
  };
}
if (typeof module !== 'undefined')
  module.exports = { alertTypes, leadMillis, newestFirst, createFeedTracker };
