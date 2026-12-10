<!--
Project: Via Nostra
File: docs/SECURITY-REVIEW.md
Purpose: The findings of a review of the riskiest parts of the backend: what was checked,
         what was found, what was fixed, and what must be done before real money moves.
-->

# Security review

This is a review of the code by reading it. It is not a penetration test. Before real customers,
pay for a professional test of the live site.

## Reviewed, and found safe

- **Payout requests.** The owner's database row is locked, the balance is checked, and the money is
  set aside in one transaction, so two requests at the same moment cannot spend the same money.
  Tested in `backend/tests/integration/payouts.test.ts`.
- **Who approves money.** Finance rank is required, and nobody can approve their own payout.
- **Identity documents.** Only verification officers can open them, every view is written to the
  audit log, nobody can approve their own verification, files are checked by their real type, and
  email must be confirmed before uploading.
- **Who can change accounts.** Only a super admin holds `users.manage` (suspend, reactivate) and
  `staff.manage` (give or take staff ranks). Nobody can change their own ranks or suspend themselves,
  every change is recorded in the audit log, and suspension takes effect on the very next request
  (and stops refresh tokens and push notifications).
- **Hand-over and return at a hub.** Staff must be assigned to the booking's hub, cannot handle a
  booking they are part of, and every action is audited.

## Found and fixed

1. **Silent cash-out after an account takeover.** Someone with a stolen login could request a payout
   to their own account and the owner would hear nothing until it was paid. Now a payout request
   immediately sends the owner a security alert (in the app, by push and by email, which cannot be
   switched off), with the destination hidden except its last 4 characters.
2. **Two super admins could remove each other at the same moment**, or one could suspend while the
   other demoted, leaving nobody with access to the staff tools. The "at least one super admin" check
   and the change now happen together under a lock, and only active super admins are counted
   (`backend/src/admin/safeguards.ts`, tested in `admin-safeguards.test.ts`).
3. **A deleted account could be reactivated**, and staff ranks could be given to an inactive account
   that someone reactivates later. Both are now refused. Taking ranks away from an inactive account
   is still allowed.
4. **Staff could cancel their own booking through the staff route**, which always refunds in full,
   skipping the normal cancellation rules. Refused now.
5. **A deduction from a renter's deposit needed no reason.** It now needs a written reason, and the
   renter is told at once, with the amount, the reason and how to dispute it within 14 days
   (`backend/tests/integration/booking-staff.test.ts`).

## Found, to fix with the real payment provider (before real money)

6. **Paying out automatically could happen twice.** `markPayoutPaid` (`backend/src/payouts/repository.ts`)
   asks the payment provider to send the money while the database transaction is still open. With
   M-Pesa today this does not matter, because payouts are sent by hand and the provider call only
   makes a placeholder. But if automatic payouts are ever added (M-Pesa B2C), the adapter must:
   - add a **processing** state, saved to the database **before** the provider is called, so a
     second click is refused while a payout is being sent;
   - send the payout's id to the provider as its **idempotency key**, so the provider itself refuses
     to pay the same payout twice;
   - treat an unclear answer (a timeout) as "unknown", never as "failed", and leave the payout in
     processing for a person to check against the provider's own records;
   - get a test for each of the points above.

## Things to know, not changed

- Support agents and verification officers can read every user's email and phone number
  (`users.read`). Support needs it; verification officers may not need the phone number.
- Anyone with `bookings.read` can open any booking, not only those at their own hub, including the
  renter's email. Hand-over, return and cancellation are limited, reading is not.
- One hub manager alone decides a deposit deduction. The audit log and the renter's message make a
  wrongful deduction visible and disputable, but a second person does not approve it. If you grow,
  consider requiring a second approval above an amount.
- M-Pesa's callback is not signed by Safaricom. It is protected by a long secret in its address and
  by the provider-side check (the system asks Safaricom itself about every payment that waits too
  long). At launch, also allow only Safaricom's callback IP addresses at your host (see `docs/MPESA.md`).

## Not reviewed yet

The staff routes for cars and hubs, the report and blog routes, and the file download routes for
photos. They have tests for who can open them, but they have not had this line-by-line read.

## Before launch

- A professional security test of the live site.
- A written plan for what to do if a staff account is taken over (see `docs/OPERATIONS.md`).
- Make sure only the people who need finance and super-admin ranks have them.

<!--
File: docs/SECURITY-REVIEW.md
END OF FILE
--><!--
Project: Via Nostra
File: docs/SECURITY-REVIEW.md
Purpose: The findings of a review of the riskiest parts of the backend: what was checked,
         what was found, what was fixed, and what must be done before real money moves.
-->

# Security review

This is a review of the code by reading it. It is not a penetration test. Before real customers,
pay for a professional test of the live site.

## Reviewed, and found safe

- **Payout requests.** The owner's database row is locked, the balance is checked, and the money is
  set aside in one transaction, so two requests at the same moment cannot spend the same money.
  Tested in `backend/tests/integration/payouts.test.ts`.
- **Who approves money.** Finance rank is required, and nobody can approve their own payout.
- **Identity documents.** Only verification officers can open them, every view is written to the
  audit log, nobody can approve their own verification, files are checked by their real type, and
  email must be confirmed before uploading.
- **Who can change accounts.** Only a super admin holds `users.manage` (suspend, reactivate) and
  `staff.manage` (give or take staff ranks). Nobody can change their own ranks or suspend themselves,
  every change is recorded in the audit log, and suspension takes effect on the very next request
  (and stops refresh tokens and push notifications).
- **Hand-over and return at a hub.** Staff must be assigned to the booking's hub, cannot handle a
  booking they are part of, and every action is audited.

## Found and fixed

1. **Silent cash-out after an account takeover.** Someone with a stolen login could request a payout
   to their own account and the owner would hear nothing until it was paid. Now a payout request
   immediately sends the owner a security alert (in the app, by push and by email, which cannot be
   switched off), with the destination hidden except its last 4 characters.
2. **Two super admins could remove each other at the same moment**, or one could suspend while the
   other demoted, leaving nobody with access to the staff tools. The "at least one super admin" check
   and the change now happen together under a lock, and only active super admins are counted
   (`backend/src/admin/safeguards.ts`, tested in `admin-safeguards.test.ts`).
3. **A deleted account could be reactivated**, and staff ranks could be given to an inactive account
   that someone reactivates later. Both are now refused. Taking ranks away from an inactive account
   is still allowed.
4. **Staff could cancel their own booking through the staff route**, which always refunds in full,
   skipping the normal cancellation rules. Refused now.
5. **A deduction from a renter's deposit needed no reason.** It now needs a written reason, and the
   renter is told at once, with the amount, the reason and how to dispute it within 14 days
   (`backend/tests/integration/booking-staff.test.ts`).

## Found, to fix with the real payment provider (before real money)

6. **Paying out automatically could happen twice.** `markPayoutPaid` (`backend/src/payouts/repository.ts`)
   asks the payment provider to send the money while the database transaction is still open. With
   M-Pesa today this does not matter, because payouts are sent by hand and the provider call only
   makes a placeholder. But if automatic payouts are ever added (M-Pesa B2C), the adapter must:
   - add a **processing** state, saved to the database **before** the provider is called, so a
     second click is refused while a payout is being sent;
   - send the payout's id to the provider as its **idempotency key**, so the provider itself refuses
     to pay the same payout twice;
   - treat an unclear answer (a timeout) as "unknown", never as "failed", and leave the payout in
     processing for a person to check against the provider's own records;
   - get a test for each of the points above.

## Things to know, not changed

- Support agents and verification officers can read every user's email and phone number
  (`users.read`). Support needs it; verification officers may not need the phone number.
- Anyone with `bookings.read` can open any booking, not only those at their own hub, including the
  renter's email. Hand-over, return and cancellation are limited, reading is not.
- One hub manager alone decides a deposit deduction. The audit log and the renter's message make a
  wrongful deduction visible and disputable, but a second person does not approve it. If you grow,
  consider requiring a second approval above an amount.
- M-Pesa's callback is not signed by Safaricom. It is protected by a long secret in its address and
  by the provider-side check (the system asks Safaricom itself about every payment that waits too
  long). At launch, also allow only Safaricom's callback IP addresses at your host (see `docs/MPESA.md`).

## Not reviewed yet

The staff routes for cars and hubs, the report and blog routes, and the file download routes for
photos. They have tests for who can open them, but they have not had this line-by-line read.

## Before launch

- A professional security test of the live site.
- A written plan for what to do if a staff account is taken over (see `docs/OPERATIONS.md`).
- Make sure only the people who need finance and super-admin ranks have them.

<!--
File: docs/SECURITY-REVIEW.md
END OF FILE
-->