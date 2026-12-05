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

## Found and fixed

1. **Silent cash-out after an account takeover.** Someone with a stolen login could request a payout
   to their own account and the owner would hear nothing until it was paid. Now a payout request
   immediately sends the owner a security alert (in the app, by push and by email, which cannot be
   switched off), with the destination hidden except its last 4 characters.

## Found, to fix with the real payment provider (before real money)

2. **Paying out can happen twice.** `markPayoutPaid` (`backend/src/payouts/repository.ts`) asks the
   payment provider to send the money while the database transaction is still open. If the provider
   sends the money and the database then fails to save, the payout still looks unpaid, and paying it
   again sends the money twice. The test provider does not care, a real one does. The real provider
   adapter must:
   - add a **processing** state, saved to the database **before** the provider is called, so a
     second click is refused while a payout is being sent;
   - send the payout's id to the provider as its **idempotency key**, so the provider itself refuses
     to pay the same payout twice;
   - treat an unclear answer (a timeout) as "unknown", never as "failed", and leave the payout in
     processing for a person to check against the provider's own records;
   - get a test for each of the points above.

## Not reviewed yet

The staff routes for users, cars, bookings and hubs, the report and blog routes, and the file
download routes for photos. They have tests for who can open them, but they have not had this
line-by-line read.

## Before launch

- A professional security test of the live site.
- A written plan for what to do if a staff account is taken over (see `docs/OPERATIONS.md`).
- Make sure only the people who need finance and super-admin ranks have them.

<!--
File: docs/SECURITY-REVIEW.md
END OF FILE
-->