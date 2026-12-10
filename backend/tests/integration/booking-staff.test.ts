// Project: Via Nostra
// File: backend/tests/integration/booking-staff.test.ts
// Purpose: Tests the safeguards on the staff booking tools through the real API and a
//          real test database: staff cannot cancel a booking they are part of, a
//          deduction from the deposit needs a written reason, and the renter is told at
//          once how much was kept, why, and how to dispute it.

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
  ledgerTotal,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('staff booking safeguards', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function paidBooking(renterRoles: string[] = ['renter']) {
    await resetData();
    const renter = await createUser({ roles: renterRoles });
    const owner = await createUser({ roles: ['owner'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const car = await createLiveCar(owner.id, hub.id);
    const renterToken = tokenFor(app, renter.id);

    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: renterToken,
      body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
    });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: renterToken })).status).toBe(200);
    return { renter, renterToken, managerToken: tokenFor(app, manager.id), bookingId };
  }

  async function startRental(s: Awaited<ReturnType<typeof paidBooking>>) {
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${s.bookingId}/handover`,
          token: s.managerToken,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect(
      (await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/confirm-receipt`, token: s.renterToken })).status,
    ).toBe(200);
  }

  const giveBack = (s: Awaited<ReturnType<typeof paidBooking>>, extra: Record<string, unknown>) =>
    api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.bookingId}/return`,
      token: s.managerToken,
      body: { odometerKm: 1200, fuelLevelPercent: 60, notes: 'Returned at the hub', ...extra },
    });

  it('does not let staff cancel a booking they are the renter of, but lets them cancel others', async () => {
    const s = await paidBooking(['renter', 'super_admin']);
    const own = await api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.bookingId}/cancel`,
      token: s.renterToken,
      body: { reason: 'Trying to dodge the rules' },
    });
    expect(own.status).toBe(403);
    const status = await pool.query<{ status: string }>(`SELECT status::text AS status FROM bookings WHERE id = $1`, [s.bookingId]);
    expect(status.rows[0]?.status).toBe('confirmed');

    const other = await createUser({ roles: ['super_admin'] });
    const cancelled = await api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.bookingId}/cancel`,
      token: tokenFor(app, other.id),
      body: { reason: 'The car is not available' },
    });
    expect(cancelled.status).toBe(200);
    expect(await ledgerTotal()).toBe(0);
  });

  it('needs a written reason for a deduction from the deposit', async () => {
    const s = await paidBooking();
    await startRental(s);

    const without = await giveBack(s, { deductionMinor: 3000 });
    expect(without.status).toBe(400);
    const tooShort = await giveBack(s, { deductionMinor: 3000, deductionReason: 'hm' });
    expect(tooShort.status).toBe(400);

    const booking = await pool.query<{ status: string }>(`SELECT status::text AS status FROM bookings WHERE id = $1`, [s.bookingId]);
    expect(booking.rows[0]?.status).not.toBe('completed');
  });

  it('tells the renter how much was kept, why, and how to dispute it', async () => {
    const s = await paidBooking();
    await startRental(s);

    const returned = await giveBack(s, { deductionMinor: 3000, deductionReason: 'Scratch on the left door' });
    expect(returned.status).toBe(200);
    expect(returned.body.depositRefundedMinor).toBe(17000);

    const notes = await pool.query<{ kind: string; body: string }>(
      `SELECT kind, body FROM notifications WHERE user_id = $1 AND title = 'Part of your deposit was kept'`,
      [s.renter.id],
    );
    expect(notes.rows).toHaveLength(1);
    expect(notes.rows[0]?.body).toContain('30.00');
    expect(notes.rows[0]?.body).toContain('Scratch on the left door');
    expect(notes.rows[0]?.body).toContain('14 days');
    expect(await ledgerTotal()).toBe(0);
  });

  it('sends no deduction message when nothing was kept', async () => {
    const s = await paidBooking();
    await startRental(s);
    expect((await giveBack(s, { deductionMinor: 0 })).status).toBe(200);
    const notes = await pool.query(
      `SELECT 1 FROM notifications WHERE user_id = $1 AND title = 'Part of your deposit was kept'`,
      [s.renter.id],
    );
    expect(notes.rowCount).toBe(0);
  });
});

// File: backend/tests/integration/booking-staff.test.ts
// END OF FILE