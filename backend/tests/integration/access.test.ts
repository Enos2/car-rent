// Project: Via Nostra
// File: backend/tests/integration/access.test.ts
// Purpose: Tests who is allowed to do what, through the real API and a real test
//          database: sign-up and login rules, people seeing only their own data, staff
//          permissions and hub isolation, what owners can and cannot see about
//          renters, and that the ledger cannot be changed or made unbalanced.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import {
  api,
  assignStaff,
  createHub,
  createLiveCar,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

const SOME_ID = '00000000-0000-4000-8000-000000000000';

describe.skipIf(!testDatabaseConfigured)('access control', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function bookedCar() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    const renterToken = tokenFor(app, renter.id);
    const startDate = addDaysIso(todayIso(), 2);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: renterToken,
      body: { carId: car.id, startDate, endDate: addDaysIso(startDate, 1) },
    });
    expect(created.status).toBe(201);
    return {
      renter,
      owner,
      hub,
      car,
      bookingId: created.body.booking.id as string,
      renterToken,
      ownerToken: tokenFor(app, owner.id),
    };
  }

  describe('sign-up and login', () => {
    const person = {
      password: 'Passw0rd123',
      fullName: 'Test Person',
      accountType: 'individual',
      roles: ['renter'],
      acceptTerms: true,
    };

    it('creates an account, then logs in and shows the account without permissions', async () => {
      await resetData();
      const email = `person${Date.now()}@test.example`;

      const registered = await api(app, {
        method: 'POST',
        url: '/auth/register',
        body: { ...person, email },
      });
      expect(registered.status).toBe(201);
      expect(registered.body.user.permissions).toEqual([]);
      expect(registered.body.user.passwordHash).toBeUndefined();

      const duplicate = await api(app, {
        method: 'POST',
        url: '/auth/register',
        body: { ...person, email },
      });
      expect(duplicate.status).toBe(409);

      const wrong = await api(app, {
        method: 'POST',
        url: '/auth/login',
        body: { email, password: 'Wrong-pass-1' },
      });
      expect(wrong.status).toBe(401);

      const login = await api(app, {
        method: 'POST',
        url: '/auth/login',
        body: { email, password: person.password },
      });
      expect(login.status).toBe(200);

      const me = await api(app, { method: 'GET', url: '/auth/me', token: login.body.accessToken });
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe(email);
    });

    it('refuses sign-up without accepting the terms', async () => {
      await resetData();
      const result = await api(app, {
        method: 'POST',
        url: '/auth/register',
        body: { ...person, email: 'noterms@test.example', acceptTerms: false },
      });
      expect(result.status).toBe(400);
    });

    it('never lets anyone sign up as staff', async () => {
      await resetData();
      const result = await api(app, {
        method: 'POST',
        url: '/auth/register',
        body: { ...person, email: 'sneaky@test.example', roles: ['super_admin'] },
      });
      expect(result.status).toBe(400);
    });
  });

  describe('private data', () => {
    it('needs a login for private pages', async () => {
      expect((await api(app, { method: 'GET', url: '/bookings/mine' })).status).toBe(401);
    });

    it('lets only the renter and the owner open a booking', async () => {
      const s = await bookedCar();
      const stranger = await createUser({ roles: ['renter'] });

      const asStranger = await api(app, {
        method: 'GET',
        url: `/bookings/${s.bookingId}`,
        token: tokenFor(app, stranger.id),
      });
      expect(asStranger.status).toBe(404);

      expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}`, token: s.renterToken })).status).toBe(200);
      expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}`, token: s.ownerToken })).status).toBe(200);
    });

    it('shows an owner only the renter\'s first name, never their email', async () => {
      const s = await bookedCar();
      const result = await api(app, { method: 'GET', url: '/bookings/owner', token: s.ownerToken });
      expect(result.status).toBe(200);
      const row = result.body.items[0];
      expect(row.renterFirstName).toBeTruthy();
      expect(row.renterEmail).toBeUndefined();
      expect(row.renterName).toBeUndefined();
    });
  });

  describe('booking rules', () => {
    it('does not let an owner book their own car', async () => {
      await resetData();
      const both = await createUser({ roles: ['owner', 'renter'] });
      const hub = await createHub();
      const car = await createLiveCar(both.id, hub.id);
      const result = await api(app, {
        method: 'POST',
        url: '/bookings',
        token: tokenFor(app, both.id),
        body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
      });
      expect(result.status).toBe(403);
    });

    it('does not let an unverified person book a car', async () => {
      await resetData();
      const owner = await createUser({ roles: ['owner'] });
      const unverified = await createUser({ roles: ['renter'], verified: false });
      const hub = await createHub();
      const car = await createLiveCar(owner.id, hub.id);
      const result = await api(app, {
        method: 'POST',
        url: '/bookings',
        token: tokenFor(app, unverified.id),
        body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
      });
      expect(result.status).toBe(403);
    });
  });

  describe('staff permissions', () => {
    it('keeps ordinary people out of the staff tools', async () => {
      const s = await bookedCar();
      for (const url of ['/admin/users', '/admin/bookings', '/admin/audit-log', '/admin/payouts']) {
        expect((await api(app, { method: 'GET', url, token: s.renterToken })).status).toBe(403);
        expect((await api(app, { method: 'GET', url })).status).toBe(401);
      }
      const payout = await api(app, {
        method: 'POST',
        url: `/admin/payouts/${SOME_ID}/pay`,
        token: s.ownerToken,
      });
      expect(payout.status).toBe(403);
    });

    it('lets staff work only at the hub they are assigned to', async () => {
      const s = await bookedCar();
      await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/pay`, token: s.renterToken });
      await pool.query(`UPDATE bookings SET start_date = current_date, end_date = current_date + 1 WHERE id = $1`, [
        s.bookingId,
      ]);

      const elsewhere = await createHub();
      const stranger = await createUser({ roles: ['hub_manager'] });
      await assignStaff(elsewhere.id, stranger.id);

      const refused = await api(app, {
        method: 'POST',
        url: `/admin/bookings/${s.bookingId}/handover`,
        token: tokenFor(app, stranger.id),
        body: { odometerKm: 10, fuelLevelPercent: 50, notes: 'Trying a different hub' },
      });
      expect(refused.status).toBe(403);

      const ownHub = await createUser({ roles: ['hub_manager'] });
      await assignStaff(s.hub.id, ownHub.id);
      const allowed = await api(app, {
        method: 'POST',
        url: `/admin/bookings/${s.bookingId}/handover`,
        token: tokenFor(app, ownHub.id),
        body: { odometerKm: 10, fuelLevelPercent: 50, notes: 'Handed over at the right hub' },
      });
      expect(allowed.status).toBe(200);
    });
  });

  describe('the ledger', () => {
    async function insertBalancedPair(): Promise<void> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const transaction = await client.query<{ id: string }>(
          `INSERT INTO ledger_transactions (kind, currency) VALUES ('test', 'USD') RETURNING id`,
        );
        const id = transaction.rows[0]?.id;
        await client.query(
          `INSERT INTO ledger_entries (transaction_id, account, currency, amount_minor)
           VALUES ($1, 'platform_cash', 'USD', 100), ($1, 'platform_revenue', 'USD', -100)`,
          [id],
        );
        await client.query('COMMIT');
      } finally {
        client.release();
      }
    }

    it('accepts a balanced transaction', async () => {
      await resetData();
      await insertBalancedPair();
      const result = await pool.query(`SELECT count(*)::int AS count FROM ledger_entries`);
      expect(result.rows[0].count).toBe(2);
    });

    it('refuses a transaction that does not add up to zero', async () => {
      await resetData();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const transaction = await client.query<{ id: string }>(
          `INSERT INTO ledger_transactions (kind, currency) VALUES ('test', 'USD') RETURNING id`,
        );
        await client.query(
          `INSERT INTO ledger_entries (transaction_id, account, currency, amount_minor)
           VALUES ($1, 'platform_cash', 'USD', 100)`,
          [transaction.rows[0]?.id],
        );
        await expect(client.query('COMMIT')).rejects.toThrow(/does not balance/);
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release();
      }
      const result = await pool.query(`SELECT count(*)::int AS count FROM ledger_entries`);
      expect(result.rows[0].count).toBe(0);
    });

    it('never allows an entry to be changed or deleted', async () => {
      await resetData();
      await insertBalancedPair();
      await expect(pool.query(`UPDATE ledger_entries SET amount_minor = 5`)).rejects.toThrow(
        /cannot be changed or deleted/,
      );
      await expect(pool.query(`DELETE FROM ledger_entries`)).rejects.toThrow(
        /cannot be changed or deleted/,
      );
    });
  });
});

// File: backend/tests/integration/access.test.ts
// END OF FILE