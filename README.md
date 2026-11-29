<!--
Project: Via Nostra
File: README.md
Purpose: Project overview for Via Nostra: how to run it, test it and deploy it.
-->

# Via Nostra

A verified car-rental marketplace where companies and individuals offer their cars,
cars are checked at a designated hub, and payments are held safely until the renter
confirms the car was received.

## Structure

- `backend/` - Fastify API (TypeScript, PostgreSQL)
- `frontend/` - Next.js website (TypeScript)

## Run it (two terminal tabs)

Backend, on http://localhost:3001:

    cd backend
    npm install
    npm run dev

Frontend, on http://localhost:3000:

    cd frontend
    npm install
    npm run dev

Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to
`frontend/.env.local`, and fill in the values, before starting.

## Demo data and the first staff member

    cd backend
    npm run seed
    npm run make-admin -- you@example.com

`npm run seed` creates demo accounts and six live cars (development only).

## Tests

    cd backend
    npm run test:unit      # fast tests, no database needed
    npm test               # everything, including the database tests

The database tests need a second, EMPTY database that exists only for tests. In Neon,
create a new database (for example `via_nostra_test`) and put its connection string in
`backend/.env` as `TEST_DATABASE_URL`. It must be a different database from
`DATABASE_URL`: the tests wipe it, and they refuse to run on a database that holds data
and was not created for tests. Without `TEST_DATABASE_URL` the database tests are skipped.

On every push, GitHub runs the checks and all tests (see `.github/workflows/ci.yml`).

## Deploying

Both the API and the website have a Dockerfile, so they run on any host that runs Docker
containers. To try them on your own computer: `docker compose up --build`.

Before real customers, you need:

- A real payment provider. Until then the API only starts in production with
  `ALLOW_TEST_PAYMENTS=true`, which is for demo and staging sites only.
- An S3-compatible bucket for uploads (`STORAGE_DRIVER=s3`), because files on a server's
  disk disappear when it is redeployed.
- A paid database and server plan. Free tiers go to sleep and have limits.
- Terms and conditions reviewed by a lawyer, and insurance for the cars.

API settings in production: `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (a real
random secret), `CORS_ORIGIN` (the website's address), the `S3_*` settings and
`STORAGE_DRIVER=s3`. Website setting: `API_URL` (the API's address ending in `/api/v1`).
Health check address of the API: `/api/v1/health`.

## What works so far

- Accounts, identity verification, staff ranks, hubs, audit log
- Cars with documents, hub inspection and public search
- Bookings, held payments in a permanent ledger, hand-over and return, payouts
- Ratings, reports, blog, legal pages, notifications and disputes
- Automated tests of the money flow and of who may do what

All API routes are under /api/v1.

<!--
File: README.md
END OF FILE
-->