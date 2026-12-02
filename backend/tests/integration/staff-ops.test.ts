// Project: Via Nostra
// File: backend/tests/integration/staff-ops.test.ts
// Purpose: Tests the staff tools through the real API and a real test database: the
//          analytics numbers and who may see the money, the CSV exports (the format,
//          the formula protection, the limits and the audit entry), the hub today board
//          (each person sees only their hubs, and the buckets are right), and the
//          two-factor reset requests (the approval rules and what the approval does).

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { createChallenge } from '../../src/mfa/repository.js';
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

describe.skipIf(!testDatabaseConfigured)('staff operations', () => {
  let app: FastifyInstance;
  let sequence = 0;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function book(renterToken: string, carId: string, startOffset: number) {
    const startDate = addDaysIso(todayIso(), startOffset);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: renterToken,
      body: { carId, startDate, endDate: addDaysIso(startDate, 1) },
    });
    expect(created.status).toBe(201);
    const id = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: renterToken })).status).toBe(200);
    return id;
  }

  async function download(token: string | undefined, kind: string, query: string) {
    sequence += 1;
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/exports/${kind}?${query}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      remoteAddress: `10.7.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
    return { status: response.statusCode, headers: response.headers, text: response.body };
  }

  describe('analytics and exports', () => {
    async function setup() {
      await resetData();
      const renter = await createUser({ roles: ['renter'] });
      const owner = await createUser({ roles: ['owner'] });
      const hub = await createHub();
      const car = await createLiveCar(owner.id, hub.id);
      const bookingId = await book(tokenFor(app, renter.id), car.id, 3);
      return {
        car,
        bookingId,
        renterToken: tokenFor(app, renter.id),
        supportToken: tokenFor(app, (await createUser({ roles: ['support_agent'] })).id),
        financeToken: tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id),
      };
    }

    it('shows booking numbers to staff and the money only to finance staff', async () => {
      const s = await setup();

      const asSupport = await api(app, { method: 'GET', url: '/admin/analytics?days=7', token: s.supportToken });
      expect(asSupport.status).toBe(200);
      expect(asSupport.body.bookings.created).toBe(1);
      expect(asSupport.body.bookings.paid).toBe(1);
      expect(asSupport.body.byDay).toHaveLength(7);
      expect(asSupport.body.byDay[6].count).toBe(1);
      expect(asSupport.body.money).toBeUndefined();

      const asFinance = await api(app, { method: 'GET', url: '/admin/analytics?days=7', token: s.financeToken });
      expect(asFinance.status).toBe(200);
      expect(asFinance.body.money).toEqual([
        {
          currency: 'USD',
          bookedMinor: 5000,
          bookings: 1,
          commissionMinor: 0,
          refundedMinor: 0,
          paidOutMinor: 0,
        },
      ]);

      expect((await api(app, { method: 'GET', url: '/admin/analytics', token: s.renterToken })).status).toBe(403);
      expect((await api(app, { method: 'GET', url: '/admin/analytics' })).status).toBe(401);
      expect((await api(app, { method: 'GET', url: '/admin/analytics?days=0', token: s.financeToken })).status).toBe(400);
    });

    it('gives finance staff a CSV file and records the download', async () => {
      const s = await setup();
      const today = todayIso();

      const file = await download(s.financeToken, 'bookings', `from=${today}&to=${today}`);
      expect(file.status).toBe(200);
      expect(String(file.headers['content-type'])).toContain('text/csv');
      expect(String(file.headers['content-disposition'])).toContain('attachment');
      expect(file.text.startsWith('\uFEFF')).toBe(true);
      const lines = file.text.trim().split('\r\n');
      expect(lines[0]).toContain('booking_id');
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain(s.bookingId);
      expect(lines[1]).not.toContain('@');

      const ledger = await download(s.financeToken, 'ledger', `from=${today}&to=${today}`);
      expect(ledger.status).toBe(200);
      expect(ledger.text.trim().split('\r\n').length).toBe(4);

      const audit = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM audit_log WHERE action = 'export.downloaded'`,
      );
      expect(audit.rows[0]?.count).toBe(2);
    });

    it('defuses formulas in text, so a car name cannot run code in a spreadsheet', async () => {
      const s = await setup();
      await pool.query(`UPDATE cars SET make = '=1+1' WHERE id = $1`, [s.car.id]);
      const today = todayIso();
      const file = await download(s.financeToken, 'bookings', `from=${today}&to=${today}`);
      expect(file.status).toBe(200);
      expect(file.text).toContain("'=1+1 Car");
    });

    it('keeps exports for finance staff only and refuses wrong ranges', async () => {
      const s = await setup();
      const today = todayIso();
      expect((await download(s.supportToken, 'bookings', `from=${today}&to=${today}`)).status).toBe(403);
      expect((await download(s.renterToken, 'bookings', `from=${today}&to=${today}`)).status).toBe(403);
      expect((await download(undefined, 'bookings', `from=${today}&to=${today}`)).status).toBe(401);

      expect((await download(s.financeToken, 'bookings', `from=${today}&to=${addDaysIso(today, -1)}`)).status).toBe(400);
      expect((await download(s.financeToken, 'bookings', `from=${addDaysIso(today, -400)}&to=${today}`)).status).toBe(400);
      expect((await download(s.financeToken, 'bookings', 'from=yesterday&to=today')).status).toBe(400);
      expect((await download(s.financeToken, 'secrets', `from=${today}&to=${today}`)).status).toBe(400);
    });
  });

  describe('the today board', () => {
    async function setup() {
      await resetData();
      const renter = await createUser({ roles: ['renter'] });
      await pool.query(`UPDATE users SET phone = '+254700000000' WHERE id = $1`, [renter.id]);
      const owner = await createUser({ roles: ['owner'] });
      const hubA = await createHub();
      const hubB = await createHub();
      const manager = await createUser({ roles: ['hub_manager'] });
      await assignStaff(hubA.id, manager.id);
      const renterToken = tokenFor(app, renter.id);

      const carToday = await createLiveCar(owner.id, hubA.id);
      const carTomorrow = await createLiveCar(owner.id, hubA.id);
      const carElsewhere = await createLiveCar(owner.id, hubB.id);
      const carWaiting = await createLiveCar(owner.id, hubA.id);
      await pool.query(`UPDATE cars SET status = 'awaiting_dropoff', live_at = NULL WHERE id = $1`, [carWaiting.id]);

      await book(renterToken, carToday.id, 0);
      await book(renterToken, carTomorrow.id, 1);
      await book(renterToken, carElsewhere.id, 0);

      return {
        hubA,
        hubB,
        carWaiting,
        managerToken: tokenFor(app, manager.id),
        adminToken: tokenFor(app, (await createUser({ roles: ['super_admin'] })).id),
        supportToken: tokenFor(app, (await createUser({ roles: ['support_agent'] })).id),
        renterToken,
      };
    }

    it('shows hub staff only their own hubs, sorted into today and tomorrow', async () => {
      const s = await setup();
      const board = await api(app, { method: 'GET', url: '/admin/today', token: s.managerToken });
      expect(board.status).toBe(200);
      expect(board.body.hubs).toHaveLength(1);

      const hub = board.body.hubs[0];
      expect(hub.id).toBe(s.hubA.id);
      expect(hub.pickups.today).toHaveLength(1);
      expect(hub.pickups.today[0].renterPhone).toBe('+254700000000');
      expect(hub.pickups.tomorrow).toHaveLength(1);
      expect(hub.pickups.late).toHaveLength(0);
      expect(hub.returns.overdue).toHaveLength(0);
      expect(hub.inspections.map((car: { id: string }) => car.id)).toEqual([s.carWaiting.id]);
    });

    it('shows super admins every hub, and others who are not assigned nothing', async () => {
      const s = await setup();
      const all = await api(app, { method: 'GET', url: '/admin/today', token: s.adminToken });
      expect(all.body.hubs).toHaveLength(2);

      const one = await api(app, { method: 'GET', url: `/admin/today?hubId=${s.hubB.id}`, token: s.adminToken });
      expect(one.body.hubs).toHaveLength(1);
      expect(one.body.hubs[0].pickups.today).toHaveLength(1);

      expect((await api(app, { method: 'GET', url: '/admin/today', token: s.supportToken })).body.hubs).toEqual([]);
      const foreign = await api(app, { method: 'GET', url: `/admin/today?hubId=${s.hubB.id}`, token: s.managerToken });
      expect(foreign.body.hubs).toEqual([]);

      expect((await api(app, { method: 'GET', url: '/admin/today', token: s.renterToken })).status).toBe(403);
      expect((await api(app, { method: 'GET', url: '/admin/today' })).status).toBe(401);
    });

    it('sorts late pick-ups, returns due and overdue cars', async () => {
      const s = await setup();
      const rows = await pool.query<{ id: string }>(
        `SELECT b.id FROM bookings b WHERE b.hub_id = $1 ORDER BY b.start_date`,
        [s.hubA.id],
      );
      const [firstId, secondId] = rows.rows.map((row) => row.id);

      // The first booking was never collected: a late pick-up.
      await pool.query(
        `UPDATE bookings SET start_date = current_date - 2, end_date = current_date - 1, days = 1 WHERE id = $1`,
        [firstId],
      );
      // The second is out on the road and should have been back yesterday.
      await pool.query(
        `UPDATE bookings SET status = 'in_progress', start_date = current_date - 3,
                             end_date = current_date - 1, days = 2 WHERE id = $1`,
        [secondId],
      );

      const board = await api(app, { method: 'GET', url: '/admin/today', token: s.managerToken });
      const hub = board.body.hubs[0];
      expect(hub.pickups.late).toHaveLength(1);
      expect(hub.returns.overdue).toHaveLength(1);
      expect(hub.pickups.today).toHaveLength(0);
      expect(hub.pickups.tomorrow).toHaveLength(0);
    });
  });

  describe('two-factor reset requests', () => {
    async function personWithMfa(roles: string[]) {
      const user = await createUser({ roles });
      await pool.query(`UPDATE users SET totp_secret_enc = 'v1.a.b.c', totp_enabled_at = now() WHERE id = $1`, [user.id]);
      return user;
    }

    async function notes(userId: string, title: string): Promise<number> {
      const result = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
        [userId, title],
      );
      return result.rows[0]?.count ?? 0;
    }

    async function lostPhone(userId: string) {
      const token = await createChallenge(userId);
      return api(app, { method: 'POST', url: '/auth/mfa/lost', body: { mfaToken: token, note: 'My phone fell in the sea' } });
    }

    it('files one request, tells the other super admins, and a super admin approves it', async () => {
      await resetData();
      const admin = await createUser({ roles: ['super_admin'] });
      const adminToken = tokenFor(app, admin.id);
      const lost = await personWithMfa(['hub_manager']);

      expect((await lostPhone(lost.id)).status).toBe(200);
      expect((await lostPhone(lost.id)).status).toBe(200);
      const rows = await pool.query(`SELECT 1 FROM mfa_reset_requests WHERE user_id = $1`, [lost.id]);
      expect(rows.rowCount).toBe(1);
      expect(await notes(admin.id, 'Someone asked to reset their two-factor login')).toBe(1);
      expect(await notes(lost.id, 'We received your request')).toBe(1);

      const list = await api(app, { method: 'GET', url: '/admin/mfa-requests', token: adminToken });
      expect(list.status).toBe(200);
      expect(list.body.items).toHaveLength(1);
      expect(list.body.items[0].email).toBe(lost.email);
      const requestId = list.body.items[0].id as string;

      expect((await api(app, { method: 'GET', url: '/admin/mfa-requests', token: tokenFor(app, lost.id) })).status).toBe(403);

      const wrongEmail = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${requestId}/approve`,
        token: adminToken,
        body: { confirmEmail: 'someone-else@test.example' },
      });
      expect(wrongEmail.status).toBe(400);

      const approved = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${requestId}/approve`,
        token: adminToken,
        body: { confirmEmail: lost.email.toUpperCase() },
      });
      expect(approved.status).toBe(200);

      const user = await pool.query(`SELECT totp_enabled_at, totp_secret_enc FROM users WHERE id = $1`, [lost.id]);
      expect(user.rows[0].totp_enabled_at).toBeNull();
      expect(user.rows[0].totp_secret_enc).toBeNull();
      expect(await notes(lost.id, 'Two-factor login was reset')).toBe(1);

      const again = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${requestId}/approve`,
        token: adminToken,
        body: { confirmEmail: lost.email },
      });
      expect(again.status).toBe(409);
    });

    it('never lets a super admin approve their own request', async () => {
      await resetData();
      const boss = await personWithMfa(['super_admin']);
      const other = await createUser({ roles: ['super_admin'] });
      await lostPhone(boss.id);

      const requestId = (
        await pool.query<{ id: string }>(`SELECT id FROM mfa_reset_requests WHERE user_id = $1`, [boss.id])
      ).rows[0]?.id;

      const own = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${requestId}/approve`,
        token: tokenFor(app, boss.id),
        body: { confirmEmail: boss.email },
      });
      expect(own.status).toBe(403);
      const stillOn = await pool.query(`SELECT totp_enabled_at FROM users WHERE id = $1`, [boss.id]);
      expect(stillOn.rows[0].totp_enabled_at).not.toBeNull();

      const byOther = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${requestId}/approve`,
        token: tokenFor(app, other.id),
        body: { confirmEmail: boss.email },
      });
      expect(byOther.status).toBe(200);
    });

    it('lets a super admin decline, and lets old requests expire', async () => {
      await resetData();
      const admin = await createUser({ roles: ['super_admin'] });
      const adminToken = tokenFor(app, admin.id);
      const first = await personWithMfa(['hub_manager']);
      const second = await personWithMfa(['finance_admin']);
      await lostPhone(first.id);
      await lostPhone(second.id);

      const ids = await pool.query<{ id: string; user_id: string }>(`SELECT id, user_id FROM mfa_reset_requests`);
      const firstRequest = ids.rows.find((row) => row.user_id === first.id)?.id;
      const secondRequest = ids.rows.find((row) => row.user_id === second.id)?.id;

      const declined = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${firstRequest}/reject`,
        token: adminToken,
        body: { reason: 'I could not reach you by phone' },
      });
      expect(declined.status).toBe(200);
      expect(await notes(first.id, 'Your two-factor reset request was declined')).toBe(1);

      await pool.query(`UPDATE mfa_reset_requests SET created_at = now() - interval '4 days' WHERE id = $1`, [secondRequest]);
      const late = await api(app, {
        method: 'POST',
        url: `/admin/mfa-requests/${secondRequest}/approve`,
        token: adminToken,
        body: { confirmEmail: second.email },
      });
      expect(late.status).toBe(409);

      const pending = await api(app, { method: 'GET', url: '/admin/mfa-requests?status=pending', token: adminToken });
      expect(pending.body.items).toHaveLength(0);
      const expired = await api(app, { method: 'GET', url: '/admin/mfa-requests?status=expired', token: adminToken });
      expect(expired.body.items).toHaveLength(1);

      // After it expired, the person may file a fresh request.
      expect((await lostPhone(second.id)).status).toBe(200);
      const fresh = await api(app, { method: 'GET', url: '/admin/mfa-requests?status=pending', token: adminToken });
      expect(fresh.body.items).toHaveLength(1);
    });

    it('only works in the middle of a login whose password was right', async () => {
      const result = await api(app, {
        method: 'POST',
        url: '/auth/mfa/lost',
        body: { mfaToken: 'A'.repeat(43) },
      });
      expect(result.status).toBe(401);
    });
  });
});

// File: backend/tests/integration/staff-ops.test.ts
// END OF FILE