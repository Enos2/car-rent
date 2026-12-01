// Project: Via Nostra
// File: backend/tests/integration/reminders.test.ts
// Purpose: Tests the booking reminders through the real API and a real test database:
//          the pick-up reminder, the return reminder and the overdue alert (to the
//          renter, the owner and the hub's staff) are each sent exactly once, and an
//          unpaid booking gets no reminder.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { runBookingReminders } from '../../src/bookings/reminders.js';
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

describe.skipIf(!testDatabaseConfigured)('booking reminders', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function scenario() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const staff = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, staff.id);
    const car = await createLiveCar(owner.id, hub.id);
    return { renter, owner, staff, car, renterToken: tokenFor(app, renter.id) };
  }

  async function book(s: Awaited<ReturnType<typeof scenario>>, startOffset: number, pay: boolean) {
    const startDate = addDaysIso(todayIso(), startOffset);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.renterToken,
      body: { carId: s.car.id, startDate, endDate: addDaysIso(startDate, 1) },
    });
    expect(created.status).toBe(201);
    const id = created.body.booking.id as string;
    if (pay) {
      expect((await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.renterToken })).status).toBe(200);
    }
    return id;
  }

  async function notes(userId: string, title: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('sends the pick-up reminder to the renter and the owner, once', async () => {
    const s = await scenario();
    await book(s, 1, true);

    expect(await runBookingReminders()).toEqual({ pickup: 1, returns: 0, overdue: 0 });
    expect(await notes(s.renter.id, 'Pick-up reminder')).toBe(1);
    expect(await notes(s.owner.id, 'Your car is being collected')).toBe(1);

    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 0, overdue: 0 });
    expect(await notes(s.renter.id, 'Pick-up reminder')).toBe(1);
  });

  it('sends no reminder for an unpaid booking or a rental that is far away', async () => {
    const s = await scenario();
    await book(s, 1, false);
    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 0, overdue: 0 });

    await resetData();
    const far = await scenario();
    await book(far, 6, true);
    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 0, overdue: 0 });
  });

  it('sends the return reminder the day before the end, once', async () => {
    const s = await scenario();
    const id = await book(s, 1, true);
    await pool.query(
      `UPDATE bookings
       SET status = 'in_progress', start_date = current_date - 2, end_date = current_date + 1,
           days = 3, pickup_reminder_sent_at = now()
       WHERE id = $1`,
      [id],
    );

    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 1, overdue: 0 });
    expect(await notes(s.renter.id, 'Return reminder')).toBe(1);
    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 0, overdue: 0 });
  });

  it('alerts the renter, the owner and the hub staff about an overdue car, once', async () => {
    const s = await scenario();
    const id = await book(s, 1, true);
    await pool.query(
      `UPDATE bookings
       SET status = 'in_progress', start_date = current_date - 3, end_date = current_date - 1,
           days = 2, pickup_reminder_sent_at = now()
       WHERE id = $1`,
      [id],
    );

    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 0, overdue: 1 });
    expect(await notes(s.renter.id, 'Your rental has ended')).toBe(1);
    expect(await notes(s.owner.id, 'Car not returned yet')).toBe(1);
    expect(await notes(s.staff.id, 'Overdue return')).toBe(1);

    expect(await runBookingReminders()).toEqual({ pickup: 0, returns: 0, overdue: 0 });
    expect(await notes(s.staff.id, 'Overdue return')).toBe(1);
  });
});

// File: backend/tests/integration/reminders.test.ts
// END OF FILE