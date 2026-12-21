// Project: Via Nostra
// File: backend/tests/integration/stuck-work.test.ts
// Purpose: Tests the "stuck work" alerts through the real API and a real test database: a car
//          waiting for review (told a day and then three days in, to the right people and once), an
//          approved car the owner has not brought in (the owner, then the owner and the hub), a
//          payment that needs review (finance, then the super admins), a car that is days overdue
//          (the hub's staff, support and super admins, then super admins), nothing for work that is
//          not old enough, and the staff page showing each person only the sections their rank allows.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { nairobiToday } from '../../src/late/fees.js';
import { runStuckWatch } from '../../src/stuck/service.js';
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

describe.skipIf(!testDatabaseConfigured)('stuck work', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function base() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const renter = await createUser({ roles: ['renter'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const admin = await createUser({ roles: ['super_admin'] });
    const finance = await createUser({ roles: ['finance_admin'] });
    const support = await createUser({ roles: ['support_agent'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const car = await createLiveCar(owner.id, hub.id);
    return {
      owner,
      renter,
      manager,
      admin,
      finance,
      support,
      hub,
      car,
      tokens: {
        renter: tokenFor(app, renter.id),
        manager: tokenFor(app, manager.id),
        admin: tokenFor(app, admin.id),
        finance: tokenFor(app, finance.id),
        support: tokenFor(app, support.id),
      },
    };
  }
  type Base = Awaited<ReturnType<typeof base>>;

  async function got(userId: string, title: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows[0]?.count ?? 0;
  }

  // A rental the renter has, moved so it should have ended `lateDays` days ago.
  async function overdueBooking(s: Base, carId: string, lateDays: number): Promise<string> {
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId, startDate: todayIso(), endDate: addDaysIso(todayIso(), 2) },
    });
    expect(created.status).toBe(201);
    const id = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${id}/handover`,
          token: s.tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/confirm-receipt`, token: s.tokens.renter })).status).toBe(200);
    const end = addDaysIso(nairobiToday(), -lateDays);
    await pool.query(`UPDATE bookings SET start_date = $2::date, end_date = $3::date WHERE id = $1`, [id, addDaysIso(end, -2), end]);
    return id;
  }

  // A payment that arrived in a wrong amount and waits for a person.
  async function paymentToReview(s: Base, hoursAgo: number): Promise<string> {
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId: s.car.id, startDate: addDaysIso(todayIso(), 30), endDate: addDaysIso(todayIso(), 31) },
    });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    await pool.query(
      `INSERT INTO payment_attempts (booking_id, provider, amount_minor, currency, status, completed_at)
       VALUES ($1, 'test', 100, 'USD', 'needs_review', now() - make_interval(hours => $2::int))`,
      [bookingId, hoursAgo],
    );
    return bookingId;
  }

  it('tells the hub and the super admins when a car has waited a day for review, then the super admins at three days, once each', async () => {
    const s = await base();
    await pool.query(`UPDATE cars SET status = 'submitted', submitted_at = now() - interval '10 hours' WHERE id = $1`, [s.car.id]);
    expect(await runStuckWatch()).toMatchObject({ carReview: 0 });

    await pool.query(`UPDATE cars SET submitted_at = now() - interval '30 hours' WHERE id = $1`, [s.car.id]);
    expect(await runStuckWatch()).toMatchObject({ carReview: 1 });
    const first = 'A car has waited a day for review';
    expect(await got(s.manager.id, first)).toBe(1);
    expect(await got(s.admin.id, first)).toBe(1);
    expect(await got(s.finance.id, first)).toBe(0);
    expect(await got(s.owner.id, first)).toBe(0);
    expect(await runStuckWatch()).toMatchObject({ carReview: 0 });
    expect(await got(s.admin.id, first)).toBe(1);

    await pool.query(`UPDATE cars SET submitted_at = now() - interval '80 hours' WHERE id = $1`, [s.car.id]);
    expect(await runStuckWatch()).toMatchObject({ carReview: 1 });
    const second = 'A car has waited 3 days for review';
    expect(await got(s.admin.id, second)).toBe(1);
    expect(await got(s.manager.id, second)).toBe(0);
    expect(await runStuckWatch()).toMatchObject({ carReview: 0 });
  });

  it('reminds the owner to bring an approved car in, then tells the owner and the hub at ten days', async () => {
    const s = await base();
    await pool.query(`UPDATE cars SET status = 'awaiting_dropoff', approved_at = now() - interval '2 days' WHERE id = $1`, [s.car.id]);
    expect(await runStuckWatch()).toMatchObject({ carDropoff: 0 });

    await pool.query(`UPDATE cars SET approved_at = now() - interval '4 days' WHERE id = $1`, [s.car.id]);
    expect(await runStuckWatch()).toMatchObject({ carDropoff: 1 });
    expect(await got(s.owner.id, 'Bring your car to the hub')).toBe(1);
    expect(await got(s.manager.id, 'An approved car has not arrived')).toBe(0);
    expect(await runStuckWatch()).toMatchObject({ carDropoff: 0 });

    await pool.query(`UPDATE cars SET approved_at = now() - interval '11 days' WHERE id = $1`, [s.car.id]);
    expect(await runStuckWatch()).toMatchObject({ carDropoff: 1 });
    expect(await got(s.owner.id, 'Your car is still waiting at home')).toBe(1);
    expect(await got(s.manager.id, 'An approved car has not arrived')).toBe(1);
    expect(await got(s.admin.id, 'An approved car has not arrived')).toBe(0);
  });

  it('tells finance when a payment waits for review, then the super admins a day later', async () => {
    const s = await base();
    await paymentToReview(s, 2);
    expect(await runStuckWatch()).toMatchObject({ paymentReview: 0 });
    await pool.query(`UPDATE payment_attempts SET completed_at = now() - interval '5 hours' WHERE status = 'needs_review'`);
    expect(await runStuckWatch()).toMatchObject({ paymentReview: 1 });
    const first = 'A payment still needs review';
    expect(await got(s.finance.id, first)).toBe(1);
    expect(await got(s.admin.id, first)).toBe(1);
    expect(await got(s.support.id, first)).toBe(0);
    expect(await runStuckWatch()).toMatchObject({ paymentReview: 0 });

    await pool.query(`UPDATE payment_attempts SET completed_at = now() - interval '30 hours' WHERE status = 'needs_review'`);
    expect(await runStuckWatch()).toMatchObject({ paymentReview: 1 });
    expect(await got(s.admin.id, 'A payment has needed review for a day')).toBe(1);
    expect(await got(s.finance.id, 'A payment has needed review for a day')).toBe(0);
  });

  it('tells the hub, support and the super admins when a car is 3 days overdue, then the super admins at a week', async () => {
    const s = await base();
    await overdueBooking(s, s.car.id, 2);
    expect(await runStuckWatch()).toMatchObject({ overdueReturn: 0 });
    await pool.query(`UPDATE bookings SET end_date = $1::date, start_date = $2::date WHERE status = 'in_progress'`, [addDaysIso(nairobiToday(), -4), addDaysIso(nairobiToday(), -6)]);
    expect(await runStuckWatch()).toMatchObject({ overdueReturn: 1 });
    const first = 'A car is 3 or more days overdue';
    expect(await got(s.manager.id, first)).toBe(1);
    expect(await got(s.support.id, first)).toBe(1);
    expect(await got(s.admin.id, first)).toBe(1);
    expect(await got(s.finance.id, first)).toBe(0);
    expect(await got(s.renter.id, first)).toBe(0);
    expect(await runStuckWatch()).toMatchObject({ overdueReturn: 0 });

    await pool.query(`UPDATE bookings SET end_date = $1::date, start_date = $2::date WHERE status = 'in_progress'`, [addDaysIso(nairobiToday(), -8), addDaysIso(nairobiToday(), -10)]);
    expect(await runStuckWatch()).toMatchObject({ overdueReturn: 1 });
    expect(await got(s.admin.id, 'A car is a week overdue')).toBe(1);
    expect(await got(s.support.id, 'A car is a week overdue')).toBe(0);
  });

  it('shows each staff member only the sections their rank allows, and nobody else anything', async () => {
    const s = await base();
    const other = await createLiveCar(s.owner.id, s.hub.id);
    await pool.query(`UPDATE cars SET status = 'submitted', submitted_at = now() - interval '30 hours' WHERE id = $1`, [other.id]);
    await paymentToReview(s, 5);
    await overdueBooking(s, s.car.id, 4);
    await pool.query(`UPDATE payment_attempts SET completed_at = now() - interval '5 hours' WHERE status = 'needs_review'`);

    const asAdmin = await api(app, { method: 'GET', url: '/admin/stuck', token: s.tokens.admin });
    expect(asAdmin.status).toBe(200);
    expect(asAdmin.body.carsWaitingReview).toHaveLength(1);
    expect(asAdmin.body.carsWaitingReview[0]).toMatchObject({ id: other.id, hours: 30 });
    expect(asAdmin.body.carsAwaitingDropoff).toEqual([]);
    expect(asAdmin.body.paymentsToReview).toHaveLength(1);
    expect(asAdmin.body.overdueReturns).toHaveLength(1);
    expect(asAdmin.body.overdueReturns[0]).toMatchObject({ lateDays: 4 });

    const asFinance = await api(app, { method: 'GET', url: '/admin/stuck', token: s.tokens.finance });
    expect(asFinance.body.paymentsToReview).toHaveLength(1);
    expect(asFinance.body.carsWaitingReview).toBeNull();
    expect(asFinance.body.carsAwaitingDropoff).toBeNull();
    expect(asFinance.body.overdueReturns).toHaveLength(1);

    const asSupport = await api(app, { method: 'GET', url: '/admin/stuck', token: s.tokens.support });
    expect(asSupport.body.overdueReturns).toHaveLength(1);
    expect(asSupport.body.carsWaitingReview).toBeNull();
    expect(asSupport.body.paymentsToReview).toBeNull();

    const asManager = await api(app, { method: 'GET', url: '/admin/stuck', token: s.tokens.manager });
    expect(asManager.body.carsWaitingReview).toHaveLength(1);
    expect(asManager.body.paymentsToReview).toBeNull();

    expect((await api(app, { method: 'GET', url: '/admin/stuck', token: s.tokens.renter })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/admin/stuck' })).status).toBe(401);
  });
});

// File: backend/tests/integration/stuck-work.test.ts
// END OF FILE