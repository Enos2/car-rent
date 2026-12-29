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
- [ ] `WEB_PROXY_SECRET` is the same random value on the API and the website, and the API log has no
      warning about it. Without it, all visitors share one request limit.
- [ ] `RATE_LIMITS` is **not** set on the live server. It is only for browser tests.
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
- [ ] The rental agreement wording was reviewed by a lawyer, and you printed one to check how it
      looks on paper.
- [ ] You decided how long support messages are kept (one year after they are resolved today), and
      the privacy policy says the same.
- [ ] Email works: a real sign-up receives a real confirmation email, and password reset works.

## Real world

- [ ] At least one hub exists with a staff member assigned, who knows how to inspect, hand over and
      receive cars.
- [ ] Every hub has a phone number that someone answers during rentals. Renters see it in reminders
      and on the "Problem on the road?" page.
- [ ] The emergency numbers on the "Problem on the road?" page and in the app are right for every
      country you operate in (they are Kenya's).
- [ ] Insurance is in place for cars in your care, and owners must show valid insurance.
- [ ] You know who answers support emails and disputes, and how fast.
- [ ] A way to be told when the site is down: a free uptime monitor that checks
      the website's `/health` every 5 minutes and emails you.

<!--
File: docs/LAUNCH-CHECKLIST.md
END OF FILE
-->