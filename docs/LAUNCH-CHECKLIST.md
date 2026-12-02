<!--
Project: Via Nostra
File: docs/LAUNCH-CHECKLIST.md
Purpose: The list to go through before real customers use Via Nostra. Tick every line.
         A line you cannot tick is a reason to wait.
-->

# Launch checklist

## Code and tests

- [ ] GitHub Actions: `CI` and `Security` are green on the latest `main`.
- [ ] No secret was ever committed (the `Security` check passes on the whole history).
- [ ] You walked through a full rental on the staging site by hand: sign up, verify, list a car,
      approve it, inspect it, book, pay, hand over, confirm receipt, return, payout.

## Accounts and settings

- [ ] Production `JWT_SECRET` and `MFA_ENCRYPTION_KEY` are new, random and secret.
- [ ] `NODE_ENV=production`. The server refuses to start with unsafe settings, so a clean start is a
      good sign.
- [ ] Two-factor login is on for every staff account, and each person saved their recovery codes.
- [ ] Only the people who need it have staff ranks. Remove the demo accounts: they must not exist in
      the production database. Never run `npm run seed` there.

## Money

- [ ] A real payment provider is connected and tested with small real amounts. `ALLOW_TEST_PAYMENTS`
      is **not** set.
- [ ] You tested a refund and a payout end to end.
- [ ] The commission rates are what you decided.
- [ ] You asked a lawyer or accountant about holding customer money, taxes and licences in your
      country.

## Data and privacy

- [ ] Files are in a **private** bucket (`STORAGE_DRIVER=s3`). Nothing is public by default.
- [ ] The database has automatic backups, and you **tested restoring one** (see `docs/OPERATIONS.md`).
- [ ] The terms, rental rules and privacy policy were reviewed by a lawyer, and the [placeholders] are
      filled in.
- [ ] Email works: a real sign-up receives a real confirmation email, and password reset works.

## Real world

- [ ] At least one hub exists with a staff member assigned, who knows how to inspect, hand over and
      receive cars.
- [ ] Insurance is in place for cars in your care, and owners must show valid insurance.
- [ ] You know who answers support emails and disputes, and how fast.
- [ ] A way to be told when the site is down: a free uptime monitor that checks
      `/api/v1/ready` every 5 minutes and emails you.

<!--
File: docs/LAUNCH-CHECKLIST.md
END OF FILE
-->