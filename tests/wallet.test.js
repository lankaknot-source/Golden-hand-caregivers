const { test } = require('node:test');
const assert = require('node:assert/strict');
const StaffWallet = require('../electron/wallet');
const { createJobWriter } = require('../electron/manual-jobs');
function fixture() {
  const db = { 'users/u': { walletBalance: 0, role: 'NURSE' } };
  const api = {
    db,
    adminId: () => 'admin',
    doc: (_, name, id) => name + '/' + id,
    runTransaction: async (_, fn) => {
      const copy = structuredClone(db);
      let writing = false;
      const result = await fn({
        get: (key) => {
          assert.equal(writing, false);
          return { data: () => copy[key] };
        },
        set: (k, v) => {
          writing = true;
          copy[k] = v;
        },
        update: (k, v) => {
          writing = true;
          Object.assign(copy[k], v);
        },
      });
      Object.assign(db, copy);
      return result;
    },
  };
  const wallet = StaffWallet.create(api);
  const job = createJobWriter({ ...api, wallet, isApprovedStaff: () => true });
  return { db, job, save: wallet.save };
}
const today = StaffWallet.today();
const input = {
  amount: '400.25',
  balance: 0,
  userId: 'u',
  mode: 'both',
  earnedDate: today,
  paidDate: today,
  bankReference: 'BK01',
  receiptImageUrl: 'data:image/jpeg;base64,YWJj',
  earningRef: 'X',
  reason: 'Night duty',
};
const work = {
  id: 'A',
  caregiverId: 'u',
  status: 'ACTIVE',
  startAt: Date.now() - 1000,
  ...StaffWallet.pricing('1400', '1000'),
};
test('zero balance + settle creates paired records and rejects repeat bank reference', async () => {
  const { save, db } = fixture();
  assert.equal(await save(input), 0);
  assert.equal(db['transactions/paid_BK01'].receiptImageUrl, input.receiptImageUrl);
  assert.equal(db['transactions/manual_u_X'].outstanding, 0);
  await assert.rejects(save({ ...input, earningRef: 'Y', bankReference: 'bk01' }), /Already/);
  assert.ok(!db['transactions/manual_u_Y']);
});
test('active job daily credit counted once, only remaining pay credited on completion', async () => {
  const { job, save, db } = fixture();
  await job('create', work);
  const daily = { ...input, jobId: 'A', mode: 'credit' };
  assert.equal(await save(daily), 400.25);
  await assert.rejects(save({ ...daily, balance: 400.25 }), /Already/);
  await assert.rejects(job('end', work), /changed/);
  await job('end', db['manual_assignments/A']);
  assert.equal(db['transactions/earn_A_final'].amount, 599.75);
  assert.equal(db['users/u'].walletBalance, 1000);
  await assert.rejects(job('end', work), /ended/);
});
test('cancel, wrong staff, invalid amount, bad slip and stale balance cannot debit', async () => {
  const { job, save, db } = fixture();
  await job('create', work);
  await job('end', { ...work, cancel: true });
  for (const patch of [
    { jobId: 'A' },
    { amount: '0' },
    { amount: '1.234' },
    { balance: 1 },
    { receiptImageUrl: '' },
    { userId: 'x' },
    { mode: 'pay' },
  ])
    await assert.rejects(save({ ...input, ...patch }));
  assert.equal(db['users/u'].walletBalance, 0);
  assert.equal(db['manual_assignments/A'].status, 'CANCELLED');
  assert.ok(!db['transactions/paid_BK01']);
});
test('multi credit partial settlement, selected limit and other balance', async () => {
  const { save, db } = fixture();
  db['users/u'].walletBalance = 10;
  await save({ ...input, balance: 10, mode: 'credit' });
  await save({ ...input, balance: 410.25, mode: 'credit', earningRef: 'Y' });
  const selected = ['X', 'Y'].map((x) => db['transactions/manual_u_' + x]);
  const pay = { ...input, mode: 'pay', balance: 810.5, amount: 500, selected };
  await assert.rejects(save({ ...pay, selected: selected.slice(0, 1) }), /exceeds/);
  assert.equal(await save(pay), 310.5);
  assert.equal(db['transactions/manual_u_Y'].outstanding, 300.5);
  assert.equal(
    await save({ ...pay, selected: [], balance: 310.5, other: 10, amount: 10, bankReference: 'ref2' }),
    300.5,
  );
});
test('full daily payment leaves prior balance intact and no second credit on closure', async () => {
  const { save, job, db } = fixture();
  db['users/u'].walletBalance = 75;
  await job('create', work);
  const payment = { ...input, balance: 75, jobId: 'A', amount: 1000 };
  await assert.rejects(save({ ...payment, amount: 1001 }), /exceeds/);
  await assert.rejects(save({ ...payment, earnedDate: '2001-01-02' }), /within/);
  assert.equal(await save(payment), 75);
  await job('end', db['manual_assignments/A']);
  assert.equal(db['users/u'].walletBalance, 75);
  assert.equal(db['users/u'].isBusy, false);
  assert.ok(!db['transactions/earn_A_final']);
});
test('historical unpriced completed work can be paid and audited by job and work day', async () => {
  const { save, db } = fixture();
  db['manual_assignments/old'] = { caregiverId: 'u', status: 'COMPLETED' };
  await save({ ...input, jobId: 'old' });
  assert.equal(db['manual_assignments/old'].credited, 400.25);
  assert.equal(db['transactions/paid_BK01'].allocations[0].id, 'earn_old_' + today);
  await assert.rejects(save({ ...input, jobId: 'old', bankReference: 'other' }), /Already/);
});
