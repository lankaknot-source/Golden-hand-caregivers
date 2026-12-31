function localJobTime(date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

// Read eligibility and write the assignment and busy flag in one transaction.
// Ending an old job must never clear a different assignment's busy flag.
function createJobWriter({ runTransaction, doc, db, isApprovedStaff, adminId, wallet }) {
  return async (action, input) => {
    if (!input?.id || !adminId() || !['start', 'create', 'end'].includes(action))
      throw Error('Administrator access and a valid job are required.');
    return runTransaction(db, async (tx) => {
      const uid = adminId();
      if (!uid) throw Error('Sign in as administrator.');
      const ref = doc(db, 'manual_assignments', input.id);
      const now = Date.now();
      const job = action === 'create' ? input : (await tx.get(ref)).data();
      if (!job?.caregiverId) throw Error('Job not found.');
      const userRef = doc(db, 'users', job.caregiverId);
      const user = (await tx.get(userRef)).data();
      if (action === 'end') {
        if (!['ACTIVE', 'SCHEDULED'].includes(job.status)) throw Error('This job has already ended.');
        if (
          wallet &&
          (input.status !== job.status ||
            (input.credited ?? 0) !== (job.credited ?? 0) ||
            input.caregiverPay !== job.caregiverPay ||
            input.caregiverId !== job.caregiverId)
        )
          throw Error('Job changed. Review the latest pay before closing.');
        const completed = job.status === 'ACTIVE' && !input.cancel;
        const changes = { status: completed ? 'COMPLETED' : 'CANCELLED', endedAt: now, endedBy: uid };
        if (completed && job.caregiverPay != null) {
          await wallet.complete(tx, { ...job, id: input.id }, userRef, user, uid);
          changes.credited = job.caregiverPay;
        }
        tx.update(ref, changes);
        if (user?.manualAssignmentId === input.id)
          tx.update(userRef, {
            isBusy: false,
            manualAssignmentActive: false,
            manualAssignmentId: null,
            manualClientName: null,
            manualBusySince: null,
          });
        return;
      }
      if (
        !user ||
        user.deleted ||
        user.isBusy ||
        user.manualAssignmentActive ||
        !['CAREGIVER', 'NURSE'].includes(user.role) ||
        !isApprovedStaff(user)
      )
        throw Error('Choose an available, verified staff member.');
      if (action === 'start') {
        if (job.status !== 'SCHEDULED' || !(job.startAt <= now))
          throw Error('The scheduled start time has not arrived or this job has changed.');
        tx.update(ref, { status: 'ACTIVE', startedAt: now, startedBy: uid });
      } else {
        if (job.leadId) {
          const leadRef = doc(db, 'website_leads', job.leadId);
          const lead = (await tx.get(leadRef)).data();
          if (!lead || lead.manualAssignmentId || ['ASSIGNED', 'APPROVED'].includes(lead.status))
            throw Error('This website lead is unavailable or already assigned.');
          tx.update(leadRef, {
            status: 'ASSIGNED',
            manualAssignmentId: job.id,
            assignedCaregiverId: job.caregiverId,
            assignedAt: now,
          });
        }
        tx.set(ref, {
          ...job,
          createdBy: uid,
          caregiverName: user.name || 'Caregiver',
          caregiverRole: user.role,
        });
      }
      if (action === 'start' || job.status === 'ACTIVE')
        tx.update(userRef, {
          isBusy: true,
          manualAssignmentActive: true,
          manualAssignmentId: input.id,
          manualClientName: null,
          manualBusySince: job.startAt,
        });
    });
  };
}
if (typeof module !== 'undefined') module.exports = { localJobTime, createJobWriter };
