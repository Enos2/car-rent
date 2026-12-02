<!--
Project: Via Nostra
File: docs/OPERATIONS.md
Purpose: How to keep Via Nostra running after launch: backups and restoring, rolling
         back a bad release, what to do when something breaks, and routine care.
-->

# Running Via Nostra

## Backups

Your data is the business. Plan for losing the database.

1. **Turn on the database provider's automatic backups** (Neon calls this "point-in-time restore" and
   keeps a history window that depends on your plan). Choose a plan with at least 7 days.
2. **Make your own copy too**, once a day, to a different place. With the PostgreSQL tools installed:
   `pg_dump "<DATABASE_URL>" --format=custom --file=backup.dump`. Store it somewhere that is not the
   same account as the database.
3. **Back up the bucket.** Turn on versioning in the bucket, so a deleted or overwritten ID document
   can be recovered.
4. **Test a restore every month.** Create an empty database, restore into it with
   `pg_restore --dbname="<NEW_URL>" backup.dump`, and point a staging copy of the API at it. A backup
   you never restored is only a hope.

## Releasing and rolling back

- Every push to `main` runs the checks. **Only deploy a commit whose checks are green.**
- Database changes only ever **add** things (new files in `backend/migrations/`). Never edit a
  migration that already ran. This is what lets you go back to the previous version of the code
  without breaking the database.
- **To roll back:** redeploy the previous green commit (your host keeps old releases). If the bad
  release added a database change, the old code still works with it.
- If a migration itself was wrong, write a **new** migration that fixes it. Do not edit the old one.

## When something breaks

1. Is `/api/v1/ready` answering? If not, look at the API's logs on your host first.
2. **Database down:** check the database provider's status page. The API reports `database: down` and
   recovers by itself when the database returns.
3. **Emails not arriving:** check the SMTP settings and your email provider's sending log. The site
   keeps working, and notifications still appear inside the site.
4. **Payment problems:** do not edit the ledger. Entries can never be changed on purpose. Use the
   finance screens, and write down what happened in the audit log notes.
5. **A staff member lost their phone and recovery codes:** `npm run reset-mfa -- their@email.com`,
   run by the server owner with the production settings.
6. **A leaked secret:** change it on the host straight away. For `JWT_SECRET` this logs everyone out,
   which is the point. Then look at the audit log for anything unusual.

## Routine care

| How often | What |
|---|---|
| Weekly | Merge the dependency update proposals that pass the checks. Look at the audit log. |
| Monthly | Test a restore. Read the finance summary: the money held should match what the payment provider shows. |
| Every launch | Walk through `docs/LAUNCH-CHECKLIST.md` again. |

<!--
File: docs/OPERATIONS.md
END OF FILE
-->