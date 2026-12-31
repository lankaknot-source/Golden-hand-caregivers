# Staff wallet

Use the main administrator account. A settlement records an external payment. It never initiates a bank transfer.

1. In Manual Jobs, set both client and staff totals or leave both blank. The margin is the difference. Completing an active priced job credits only the remaining pay. Cancelling leaves existing earnings intact.
2. Open Wallet from the job or staff profile. To record past work, select Add earning, the job, the work date and the amount. One entry per job per day is supported, plus any automatic completion balance. For unrelated work, choose No linked job and enter a unique earning reference and a reason. Staff can see the reason.
3. For an already-paid earning that has never been recorded, use Add earning & settle now. The new credit and debit cancel each other out. Existing wallet funds stay untouched.
4. For earnings already in the wallet use Settle outstanding earnings. Review the selected items and enter the full amount or a smaller amount. The selection is applied from top to bottom. Other wallet balance covers earnings from before item tracking or from regular app bookings.
5. Record the bank payment date and a unique transfer reference. Attach a JPEG, PNG or WebP image and confirm payment. Reusing a bank reference is blocked across staff. If a connection drops, reload the history before retrying with the same reference.
6. Review the paid entry and open View slip. In the updated Flutter app use Wallet → Transactions → View payment slip. Old debit receipts in the same collection are supported. If no record exists, reconcile against the bank before recording anything. A zero balance alone does not prove payment.

## Rollout

- Test on staging with a main admin and two separate caregiver accounts. Confirm the other account cannot read receipts. Deploy the reviewed Firestore rules before use. Do not revert to the old generic transaction access rule.
- The bundled rules limit transaction writes to administrators and legacy self-service fee records. Verify any separate booking or top-up integrations against staging. The original rules already protect user wallet balances against non-admin updates.
- Ship the Flutter caregiver update and the Electron admin update separately. Both use the existing users and transactions collections. No backfill runs.
- Keep the previous app builds. If a rollback is needed, pause wallet writes first. Old admin versions ignore item allocations. Restoring an app build does not undo recorded transactions.
