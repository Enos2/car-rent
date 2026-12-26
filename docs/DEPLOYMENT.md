<!--
Project: Via Nostra
File: docs/DEPLOYMENT.md
Purpose: How to put Via Nostra on the internet: what each piece needs, which free
         services can host which piece, and the order to do it in.
-->

# Deploying Via Nostra

Via Nostra has four parts. Each can be hosted separately.

| Part | What it is | Where it can run |
|---|---|---|
| Website | The Next.js app in `frontend/` | Cloudflare Pages or Workers, Vercel, Netlify, or any Docker host |
| API | The Fastify app in `backend/` | Render, Fly.io, Railway or any Docker host |
| Database | PostgreSQL | Neon (what you use now), Supabase, or the host's own |
| Files | ID documents and car photos | An S3-compatible bucket (Cloudflare R2, AWS S3, Backblaze B2) |

## What is safe to host for free

Free plans are fine for a **demo or staging site**: you can show the project, test with friends and fix
bugs. They are **not** fine for real customers:

- Free servers go to sleep after a while of no visits and take 30 seconds or more to wake up. The
  reminders and the "unpaid booking expires" timers stop while the server sleeps.
- Free databases have storage and usage limits and can pause.
- Free plans often forbid commercial use (for example Vercel's free plan), and have no promise of
  availability.
- You will hold other people's **ID documents and money**. That needs a paid, backed-up database, a
  private bucket and a payment provider, all under your own accounts and paid for by you.

## Order of work

1. **Make the checks green.** Push to GitHub. In the **Actions** tab, `CI` and `Security` must be green.
2. **Create the bucket.** Make a private S3-compatible bucket and an access key limited to that bucket.
3. **Create the production database.** A new database, separate from the one you develop with. Turn on
   automatic backups (see `docs/OPERATIONS.md`).
4. **Deploy the API.** Use `backend/Dockerfile`. Set the settings listed below. The health check
   address is `/api/v1/ready`. Migrations run by themselves when the server starts.
5. **Deploy the website.** Use `frontend/Dockerfile`, or the host's Next.js support. Set `API_URL` to the
   API's address ending in `/api/v1`, and `WEB_PROXY_SECRET` to the same value as on the API.
6. **Set the two addresses.** On the API, `CORS_ORIGIN` and `APP_URL` are the website's address. They
   must match exactly, with `https://` and no trailing slash.
7. **Create the first super admin.** Sign up on the live website. Then run, with the production
   settings: `npm run make-admin -- you@example.com`. Turn on two-factor login straight away.
8. **Walk through `docs/LAUNCH-CHECKLIST.md`.**

## API settings (production)

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | The port the host expects (3001 by default) |
| `DATABASE_URL` | The production database's connection string |
| `DATABASE_SSL` | `true` |
| `JWT_SECRET` | A new random value of 48 or more characters. Never reuse the development one |
| `MFA_ENCRYPTION_KEY` | A separate random value of 32 or more characters (recommended) |
| `CORS_ORIGIN` | The website's address, such as `https://www.example.com` |
| `APP_URL` | The same address |
| `WEB_PROXY_SECRET` | A random value of 32 or more characters, the same as on the website |
| `STORAGE_DRIVER` | `s3`, with `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| `MAIL_DRIVER` | `smtp`, with `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` |
| `PAYMENT_PROVIDER` | Until a real provider exists, `test` together with `ALLOW_TEST_PAYMENTS=true` (demo only) |
| `STAFF_MFA` | Leave unset: staff two-factor login is required in production |

To make a random value on Windows PowerShell: `node -p "require('crypto').randomBytes(48).toString('hex')"`.
Keep these values in your host's secret settings, never in the code and never in chat.

## Website settings (production)

| Setting | Value |
|---|---|
| `API_URL` | The API's address ending in `/api/v1`, such as `https://api.example.com/api/v1` |
| `WEB_PROXY_SECRET` | The same value as on the API |

The website reads the visitor's address from the last entry of `X-Forwarded-For`, which your host's
proxy adds. If you put another service in front (such as a CDN), check that this is still the visitor.

## Docker, if you want to try the images on your computer

Install Docker Desktop, then from the `car-rent` folder: `docker compose up --build`.

<!--
File: docs/DEPLOYMENT.md
END OF FILE
-->