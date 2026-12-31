async function compressBankSlip(file) {
  if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15000000)
    throw Error('Choose a JPEG, PNG or WebP slip up to 15 MB.');
  const img = await createImageBitmap(file).catch(() => {
    throw Error('Cannot read this image. Select a different slip.');
  });
  try {
    const canvas = document.createElement('canvas'),
      scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= 850000) return data;
    }
    throw Error('Please select a smaller slip.');
  } finally {
    img.close();
  }
}
function createWalletPanel({ wallet, load, jobs, view, notify }) {
  const root = document.getElementById('modal-payout-section');
  let session = 0;
  const money = (n) =>
    'Rs. ' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function close() {
    session++;
    root.replaceChildren();
  }
  async function open(uid, message = '', jobId) {
    close();
    const token = session;
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Reload wallet';
    reload.onclick = () => open(uid, '', jobId);
    root.textContent = 'Loading wallet…';
    try {
      const { balance, rows } = await load(uid);
      if (token !== session) return;
      const available = rows.filter((r) => r.type === 'CREDIT' && r.outstanding > 0);
      const legacy =
        StaffWallet.cents(balance) - available.reduce((n, r) => n + StaffWallet.cents(r.outstanding), 0);
      root.innerHTML = `<div class="flex justify-between items-center"><h3 class="font-black text-xl">Staff wallet</h3><span id="reload"></span></div>
 <p class="text-sm text-slate-500">Unpaid balance</p><strong class="text-2xl text-emerald-700" id="balance"></strong>
 <form class="staff-pay" autocomplete="off"><fieldset>
 <label>Action<select name="mode"><option value="pay">Settle outstanding earnings</option><option value="credit">Add earning</option><option value="both">Add earning & settle now</option></select></label>
 <div id="pick"><b>Apply payment to</b><div id="choices"></div></div>
 <div id="add">
 <label>Manual job<select name="job"><option value="">No linked job</option></select></label>
 <label id="unique">Unique earning reference<input name="earningRef" maxlength="90" placeholder="e.g. SHIFT-001"></label>
 <label>Work date<input type="date" name="earnedDate"></label>
 <label>Reason (required without a job, visible to staff)<input name="reason" maxlength="160"></label>
 </div>
 <label>Amount (LKR)<input type="number" min="0.01" required step="0.01" name="amount"></label>
 <div id="pay">
 <label>Bank payment date<input type="date" name="paidDate"></label>
 <label>Bank transfer reference<input name="bankReference" maxlength="90"></label>
 <label>Payment slip<input type="file" accept="image/jpeg,image/png,image/webp" name="slip"></label>
 <label><input type="checkbox" name="confirmed"> I already paid this amount. This records a payment only.</label>
 </div>
 <button class="bg-emerald-700 text-white font-bold rounded-xl p-3 w-full"></button>
 </fieldset></form>
 <p role="status" class="text-sm font-bold my-2"></p><h4 class="font-bold mt-5">Wallet history</h4><div id="ledger" class="max-h-72 overflow-auto"></div>`;
      const el = (s) => root.querySelector(s),
        form = el('form'),
        f = form.elements,
        button = el('form button'),
        status = el('[role=status]');
      el('#reload').append(reload);
      el('#balance').textContent = money(balance);
      status.textContent = message;
      for (const name of ['earnedDate', 'paidDate']) f[name].value = f[name].max = StaffWallet.today();
      for (const j of jobs().filter(
        (j) =>
          j.caregiverId === uid &&
          ['ACTIVE', 'COMPLETED'].includes(j.status) &&
          (!j.caregiverPay || j.credited < j.caregiverPay || !j.credited),
      )) {
        const left = j.caregiverPay
          ? money(j.caregiverPay - (j.credited || 0)) + ' uncredited'
          : 'No fixed pay';
        f.job.add(
          new Option(
            [j.clientName, j.service, new Date(j.startAt).toLocaleDateString(), left].join(' · '),
            j.id,
          ),
        );
      }
      const assigned = jobs().find((j) => j.id === jobId && j.caregiverId === uid);
      if (assigned && [...f.job.options].some((o) => o.value === jobId)) {
        f.job.value = jobId;
        if (assigned.endedAt) f.earnedDate.value = StaffWallet.today(new Date(assigned.endedAt));
      }
      const options = [...available];
      if (legacy > 0) options.push({ description: 'Other wallet balance', outstanding: legacy / 100 });
      const boxes = options.map((r) => {
        const job = jobs().find((j) => j.id === r.jobId);
        const label = document.createElement('label'),
          check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = !assigned || r.jobId === jobId;
        label.append(
          check,
          ' ' +
            [r.earnedDate, job?.clientName, r.description, money(r.outstanding)].filter(Boolean).join(' · '),
        );
        el('#choices').append(label);
        return check;
      });
      function sync() {
        const mode = f.mode.value;
        el('#add').hidden = mode === 'pay';
        el('#pay').hidden = mode === 'credit';
        el('#pick').hidden = mode !== 'pay';
        el('#unique').hidden = !!f.job.value;
        f.amount.value =
          mode === 'pay'
            ? (
                options.reduce(
                  (n, r, i) => n + (boxes[i].checked ? StaffWallet.cents(r.outstanding) : 0),
                  0,
                ) / 100
              ).toFixed(2)
            : '';
        button.textContent = f.mode.selectedOptions[0].textContent;
        button.disabled = mode === 'pay' && (legacy < 0 || !Number(f.amount.value));
        f.confirmed.checked = false;
      }
      f.mode.value = balance > 0 && (!f.job.value || boxes.some((b) => b.checked)) ? 'pay' : 'credit';
      if (assigned && !f.job.value && !boxes.some((b) => b.checked))
        status.textContent =
          'No outstanding earnings linked to this job. Check history before adding a new earning.';
      f.mode.onchange = sync;
      f.job.onchange = () => {
        const job = jobs().find((j) => j.id === f.job.value);
        f.earnedDate.value = StaffWallet.today(new Date(job?.endedAt || Date.now()));
        sync();
      };
      for (const field of [f.amount, f.bankReference, f.slip, f.paidDate])
        field.oninput = () => {
          f.confirmed.checked = false;
        };
      boxes.forEach((b) => (b.onchange = sync));
      sync();
      if (legacy < 0)
        status.textContent = 'Balance and unpaid earnings disagree. Review history before settling.';
      if (!rows.length) el('#ledger').textContent = 'No transactions yet.';
      for (const row of rows) {
        const line = document.createElement('div');
        line.className = 'border-t py-3 text-sm';
        line.textContent = [
          row.paidDate ||
            row.earnedDate ||
            new Date(row.timestamp?.toMillis?.() ?? row.timestamp).toLocaleDateString(),
          row.type === 'DEBIT' && row.receiptImageUrl ? 'Paid' : row.type,
          money(row.amount),
          jobs().find((j) => j.id === row.jobId)?.clientName,
          row.description,
          row.bankReference,
          row.outstanding != null ? 'Unpaid ' + money(row.outstanding) : '',
        ]
          .filter(Boolean)
          .join(' · ');
        if (row.receiptImageUrl) {
          const link = document.createElement('button');
          link.className = 'block text-emerald-700 underline font-bold';
          link.textContent = 'View slip';
          link.onclick = () => view([{ label: 'Payment slip', source: row.receiptImageUrl }]);
          line.append(link);
        }
        el('#ledger').append(line);
      }
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (token !== session || el('fieldset').disabled) return;
        const input = {
          ...Object.fromEntries(new FormData(form)),
          balance,
          userId: uid,
          jobId: f.job.value,
          selected: f.mode.value === 'pay' ? available.filter((r, i) => boxes[i].checked) : [],
          other: legacy > 0 && boxes.at(-1).checked ? legacy / 100 : 0,
        };
        const fieldset = el('fieldset');
        fieldset.disabled = reload.disabled = true;
        status.textContent = 'Processing…';
        try {
          if (input.mode !== 'credit') {
            if (!input.confirmed) throw Error('Confirm that the bank payment has already been made.');
            input.receiptImageUrl = await compressBankSlip(input.slip);
          }
          if (token !== session) return;
          const next = await wallet.save(input);
          if (token !== session) return;
          const done = 'Saved · Unpaid balance ' + money(next);
          notify(done, 'success');
          open(uid, done);
        } catch (err) {
          status.textContent = err.message;
        } finally {
          fieldset.disabled = reload.disabled = false;
        }
      };
    } catch (err) {
      if (token === session)
        root.replaceChildren(message + ' Wallet unavailable. ' + err.message + ' ', reload);
    }
  }
  return { open, close };
}
