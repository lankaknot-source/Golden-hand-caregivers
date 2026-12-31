// Firestore and the mobile clients use rupees. Calculate in integer cents.
const StaffWallet = (() => {
  function cents(value) {
    const n = Number(value),
      c = Math.round(n * 100);
    if (!Number.isSafeInteger(c) || c < 0 || Math.abs(c - n * 100) > 0.0001)
      throw Error('Invalid rupee amount.');
    return c;
  }
  function amount(value) {
    if (!/^\d+(\.\d{1,2})?$/.test(String(value)) || !cents(value))
      throw Error('Enter a positive amount with up to two decimal places.');
    return cents(value);
  }
  function pricing(client, pay) {
    if (!client && !pay) return {};
    const a = amount(client),
      b = amount(pay);
    return { clientPay: a / 100, caregiverPay: b / 100, margin: (a - b) / 100 };
  }
  function today(date = new Date()) {
    return new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  function day(s) {
    if (
      !/^\d{4}-\d\d-\d\d$/.test(s) ||
      !Number.isFinite(Date.parse(s)) ||
      new Date(s).toISOString().slice(0, 10) !== s ||
      s > today()
    )
      throw Error('Choose a valid date up to today.');
    return s;
  }
  function reference(s) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9./_-]{0,89}$/.test(s || ''))
      throw Error('Enter a unique reference using letters, numbers or ./_-');
    return encodeURIComponent(s.toUpperCase());
  }
  function create({ runTransaction, doc, db, adminId }) {
    const record = (id) => doc(db, 'transactions', id);
    async function unused(tx, id) {
      if ((await tx.get(record(id))).data())
        throw Error('Already recorded. Check wallet history before retrying.');
    }
    async function complete(tx, job, userRef, user, admin) {
      const remaining = cents(job.caregiverPay) - cents(job.credited ?? 0);
      if (!remaining) return;
      if (remaining < 0 || !user || user.deleted) throw Error('Review job earnings before closing.');
      const id = 'earn_' + job.id + '_final';
      await unused(tx, id);
      tx.set(record(id), {
        id,
        userId: job.caregiverId,
        createdBy: admin,
        jobId: job.id,
        type: 'CREDIT',
        amount: remaining / 100,
        outstanding: remaining / 100,
        description: 'Manual job completed',
        earnedDate: today(),
        timestamp: Date.now(),
        status: 'COMPLETED',
      });
      tx.update(userRef, { walletBalance: (cents(user.walletBalance ?? 0) + remaining) / 100 });
    }
    async function save(input) {
      const {
        userId,
        mode,
        jobId,
        reason,
        earnedDate,
        paidDate,
        bankReference,
        receiptImageUrl,
        selected = [],
        other = 0,
      } = input;
      if (!adminId() || !userId || !['credit', 'pay', 'both'].includes(mode))
        throw Error('Administrator and staff required.');
      const sum = amount(input.amount),
        add = mode !== 'pay',
        pay = mode !== 'credit';
      if (add) day(earnedDate);
      if (pay) {
        day(paidDate);
        if (
          !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(receiptImageUrl) ||
          receiptImageUrl.length > 850000
        )
          throw Error('Upload a valid payment slip.');
      }
      const debitId = pay ? 'paid_' + reference(bankReference) : null;
      const creditId = add
        ? jobId
          ? 'earn_' + jobId + '_' + earnedDate
          : 'manual_' + encodeURIComponent(userId) + '_' + reference(input.earningRef)
        : null;
      const note = reason?.trim();
      if (add && !jobId && !note) throw Error('Enter the reason for this earning.');
      if (new Set(selected.map((x) => x.id)).size !== selected.length || selected.length > 100)
        throw Error('Select up to 100 different earnings.');
      const admin = adminId();
      return runTransaction(db, async (tx) => {
        if (!admin || admin !== adminId()) throw Error('Sign in again.');
        const userRef = doc(db, 'users', userId);
        const user = (await tx.get(userRef)).data();
        if (!user || user.deleted || !['CAREGIVER', 'NURSE'].includes(user.role))
          throw Error('Staff account unavailable.');
        const balance = cents(user.walletBalance ?? 0);
        if (balance !== cents(input.balance)) throw Error('Balance changed. Reload wallet and review.');
        if (pay) await unused(tx, debitId);
        if (add) await unused(tx, creditId);
        const timestamp = Date.now(),
          common = { userId, createdBy: admin, status: 'COMPLETED', timestamp };
        const allocations = [];
        if (mode === 'pay') {
          if (sum > balance) throw Error('Insufficient balance.');
          let left = sum;
          for (const item of selected) {
            const row = (await tx.get(record(item.id))).data();
            if (
              row?.type !== 'CREDIT' ||
              row.userId !== userId ||
              !row.outstanding ||
              cents(row.outstanding) !== cents(item.outstanding)
            )
              throw Error('Earnings changed. Reload wallet.');
            const take = Math.min(left, cents(row.outstanding));
            allocations.push({
              id: item.id,
              amount: take / 100,
              remaining: (cents(row.outstanding) - take) / 100,
            });
            left -= take;
            if (!left) break;
          }
          if (left > cents(other)) throw Error('Payment exceeds selected earnings.');
          if (left) allocations.push({ id: null, amount: left / 100 });
          for (const a of allocations) if (a.id) tx.update(record(a.id), { outstanding: a.remaining });
        }
        if (add) {
          if (jobId) {
            const jobRef = doc(db, 'manual_assignments', jobId),
              job = (await tx.get(jobRef)).data();
            if (job?.caregiverId !== userId || !['ACTIVE', 'COMPLETED'].includes(job.status))
              throw Error('Select an active or completed job for this caregiver.');
            if (
              (job.startAt && earnedDate < today(new Date(job.startAt))) ||
              (job.endedAt && earnedDate > today(new Date(job.endedAt)))
            )
              throw Error('Choose a date within the job.');
            const total = cents(job.credited ?? 0) + sum;
            if (job.caregiverPay != null && total > cents(job.caregiverPay))
              throw Error('Amount exceeds remaining job pay.');
            tx.update(jobRef, { credited: total / 100 });
          }
          tx.set(record(creditId), {
            ...common,
            id: creditId,
            type: 'CREDIT',
            amount: sum / 100,
            jobId: jobId || null,
            earnedDate,
            description: note || 'Manual job earning',
            outstanding: pay ? 0 : sum / 100,
          });
          if (pay) allocations.push({ id: creditId, amount: sum / 100, remaining: 0 });
        }
        if (pay)
          tx.set(record(debitId), {
            ...common,
            id: debitId,
            timestamp: timestamp + (add ? 1 : 0),
            type: 'DEBIT',
            amount: sum / 100,
            description: 'Bank payment · ' + paidDate,
            receiptImageUrl,
            paidDate,
            bankReference,
            allocations,
          });
        const next = (balance + (add ? sum : 0) - (pay ? sum : 0)) / 100;
        tx.update(userRef, { walletBalance: next });
        return next;
      });
    }
    return { save, complete };
  }
  return { create, cents, pricing, today };
})();
if (typeof module !== 'undefined') module.exports = StaffWallet;
