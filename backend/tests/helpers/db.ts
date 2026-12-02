// Project: Via Nostra
// File: backend/tests/helpers/db.ts
// Purpose: Shared tools for the database tests: a safety check that refuses to run on
//          a real database, starting and stopping the API, wiping the test data,
//          creating test people, hubs and cars, sending requests to the API, and
//          reading the ledger.

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { pool, runMigrations } from '../../src/db.js';

export const testDatabaseConfigured = process.env.TEST_DB_CONFIGURED === 'yes';

// Refuses to continue unless the database is empty or was made for tests. This stops
// the tests from ever wiping a real database by mistake.
async function assertSafeTestDatabase(): Promise<void> {
  const mainUrl = process.env.TEST_MAIN_DATABASE_URL ?? '';
  if (mainUrl && mainUrl === process.env.DATABASE_URL) {
    throw new Error('TEST_DATABASE_URL must be a different database from DATABASE_URL.');
  }
  const result = await pool.query<{ users: string | null; marker: string | null }>(
    `SELECT to_regclass('public.users')::text AS users,
            to_regclass('public.via_nostra_test_marker')::text AS marker`,
  );
  const row = result.rows[0];
  if (row?.users && !row.marker) {
    throw new Error(
      'Refusing to run: this database already holds data and was not created for tests. ' +
        'Create a new, empty database for TEST_DATABASE_URL.',
    );
  }
  await pool.query(
    'CREATE TABLE IF NOT EXISTS via_nostra_test_marker (created_at timestamptz DEFAULT now())',
  );
}

export async function startTestApp(): Promise<FastifyInstance> {
  await assertSafeTestDatabase();
  const app = await buildApp();
  await runMigrations(app.log);
  await app.ready();
  return app;
}

export async function stopTestApp(app: FastifyInstance): Promise<void> {
  await app.close();
  await pool.end();
}

// Deletes everything in the test database except the migration records.
export async function resetData(): Promise<void> {
  const tables = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename NOT IN ('schema_migrations', 'via_nostra_test_marker')`,
  );
  if (tables.rows.length === 0) {
    return;
  }
  const list = tables.rows.map((row) => `"${row.tablename}"`).join(', ');
  await pool.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

let counter = 0;
function nextNumber(): number {
  counter += 1;
  return counter;
}

export type TestUser = { id: string; email: string };

export async function createUser(options: {
  roles: string[];
  verified?: boolean;
  accountType?: 'individual' | 'company';
}): Promise<TestUser> {
  const number = nextNumber();
  const email = `user${number}-${Date.now()}@test.example`;
  const accountType = options.accountType ?? 'individual';
  const result = await pool.query<{ id: string }>(
    `INSERT INTO users
       (email, password_hash, full_name, account_type, company_name, roles, verification_status)
     VALUES ($1, 'not-a-real-hash', $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      email,
      `Test User ${number}`,
      accountType,
      accountType === 'company' ? 'Test Company' : null,
      options.roles,
      options.verified === false ? 'unverified' : 'verified',
    ],
  );
  const id = result.rows[0]?.id;
  if (!id) {
    throw new Error('Could not create a test user');
  }
  return { id, email };
}

export async function createHub(): Promise<{ id: string }> {
  const number = nextNumber();
  const result = await pool.query<{ id: string }>(
    `INSERT INTO hubs (name, city, country_code, address)
     VALUES ($1, 'Test City', 'XX', '1 Test Street') RETURNING id`,
    [`Test Hub ${number}`],
  );
  const id = result.rows[0]?.id;
  if (!id) {
    throw new Error('Could not create a test hub');
  }
  return { id };
}

export async function assignStaff(hubId: string, userId: string): Promise<void> {
  await pool.query(`INSERT INTO hub_staff (hub_id, user_id) VALUES ($1, $2)`, [hubId, userId]);
}

export async function createLiveCar(
  ownerId: string,
  hubId: string,
  options: { dailyPriceMinor?: number; depositMinor?: number } = {},
): Promise<{ id: string }> {
  const number = nextNumber();
  const result = await pool.query<{ id: string }>(
    `INSERT INTO cars
       (owner_id, hub_id, status, make, model, year, plate_number, seats, transmission,
        fuel_type, currency, daily_price_minor, deposit_minor, min_rental_days, max_rental_days,
        submitted_at, approved_at, live_at)
     VALUES ($1, $2, 'live', 'Test', 'Car', 2022, $3, 5, 'automatic', 'petrol', 'USD',
             $4, $5, 1, 30, now(), now(), now())
     RETURNING id`,
    [ownerId, hubId, `TEST ${number}`, options.dailyPriceMinor ?? 5000, options.depositMinor ?? 20000],
  );
  const id = result.rows[0]?.id;
  if (!id) {
    throw new Error('Could not create a test car');
  }
  return { id };
}

export function tokenFor(app: FastifyInstance, userId: string): string {
  return app.jwt.sign({ sub: userId, exp: Math.floor(Date.now() / 1000) + 3600 });
}

let requestCounter = 0;

// Sends a request to the API without a network. Every request comes from a different
// pretend address, so the request-rate limits never get in the way of a test.
export async function api(
  app: FastifyInstance,
  options: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    url: string;
    token?: string;
    body?: unknown;
  },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<{ status: number; body: any }> {
  requestCounter += 1;
  const response = await app.inject({
    method: options.method,
    url: `/api/v1${options.url}`,
    headers: options.token ? { authorization: `Bearer ${options.token}` } : {},
    ...(options.body !== undefined ? { payload: options.body as Record<string, unknown> } : {}),
    remoteAddress: `10.${(requestCounter >> 16) & 255}.${(requestCounter >> 8) & 255}.${requestCounter & 255}`,
  });
  return {
    status: response.statusCode,
    body: response.body ? JSON.parse(response.body) : null,
  };
}

// The total of every ledger account, such as { platform_cash: 25000, ... }.
export async function ledgerBalances(): Promise<Record<string, number>> {
  const result = await pool.query<{ account: string; total: number }>(
    `SELECT account, SUM(amount_minor)::int AS total FROM ledger_entries GROUP BY account`,
  );
  return Object.fromEntries(result.rows.map((row) => [row.account, row.total]));
}

// Every ledger transaction must add up to zero, so the whole ledger always does too.
export async function ledgerTotal(): Promise<number> {
  const result = await pool.query<{ total: number }>(
    `SELECT COALESCE(SUM(amount_minor), 0)::int AS total FROM ledger_entries`,
  );
  return result.rows[0]?.total ?? 0;
}

export async function ledgerTransactionCount(): Promise<number> {
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM ledger_transactions`,
  );
  return result.rows[0]?.count ?? 0;
}

// File: backend/tests/helpers/db.ts
// END OF FILE