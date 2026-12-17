// Project: Via Nostra
// File: backend/tests/integration/weekend.test.ts
// Purpose: Tests weekend pricing through the real API and a real test database: the owner
//          sets it (with its limits), anyone can see it, a search and a booking price each
//          day by its own date, a rental with no weekend day is untouched, it works with the
//          long-rental discount and a discount code, the owner earns on the weekend-adjusted
//          price, the books balance, a cheaper weekend works too, and only the owner can
//          change it.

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
  ledgerBalances,
  ledgerTotal,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('weekend pricing', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // The first day at least 3 days from today that falls on this weekday (0 = Sunday, 5 = Friday).
  function next(weekday: number): number {
    for (let offset = 3; offset < 20; offset += 1) {
      if (new Date(`${addDaysIso(todayIso(), offset)}T00:00:00Z`).getUTCDay() === weekday) {
        return offset;
      }
    }
    throw new Error('No such weekday');
  }
  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  async function setup() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const renter = await createUser({ roles: ['renter'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const car = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET max_rental_days = 60 WHERE id = $1`, [car.id]);
    return {
      car,
      tokens: {
        owner: tokenFor(app, owner.id),
        renter: tokenFor(app, renter.id),
        manager: tokenFor(app, manager.id),
        stranger: tokenFor(app, (await createUser({ roles: ['owner'] })).id),
      },
    };
  }
  type Scenario = Awaited<ReturnType<typeof setup>>;

  const setWeekend = (s: Scenario, weekendPercent: unknown, token = s.tokens.owner) =>
    api(app, { method: 'PUT', url: `/cars/${s.car.id}/weekend`, token, body: { weekendPercent } });

  const book = (s: Scenario, start: number, end: number) =>
    api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId: s.car.id, startDate: day(start), endDate: day(end) },
    });

  it('lets the owner set it, anyone see it, and nobody else change it', async () => {
    const s = await setup();
    expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/weekend` })).body).toEqual({ weekendPercent: 0 });
    expect((await setWeekend(s, 20)).status).toBe(200);
    expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/weekend` })).body).toEqual({ weekendPercent: 20 });
    expect((await setWeekend(s, -30)).status).toBe(200);
    expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/weekend` })).body).toEqual({ weekendPercent: -30 });

    expect((await setWeekend(s, 20, s.tokens.stranger)).status).toBe(404);
    expect((await setWeekend(s, 20, s.tokens.renter)).status).toBe(404);
    expect((await api(app, { method: 'PUT', url: `/cars/${s.car.id}/weekend`, body: { weekendPercent: 5 } })).status).toBe(401);
    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'car.weekend_pricing_changed'`);
    expect(audit.rowCount).toBe(2);
  });

  it('refuses a change that is too big, too small or not a whole number', async () => {
    const s = await setup();
    expect((await setWeekend(s, 101)).status).toBe(400);
    expect((await setWeekend(s, -51)).status).toBe(400);
    expect((await setWeekend(s, 2.5)).status).toBe(400);
    expect((await setWeekend(s, 'lots')).status).toBe(400);
    expect((await setWeekend(s, 100)).status).toBe(200);
    expect((await setWeekend(s, -50)).status).toBe(200);
    expect((await setWeekend(s, 0)).status).toBe(200);
  });

  it('prices each day by its own date, in a search and in a booking', async () => {
    const s = await setup();
    await setWeekend(s, 20);
    const friday = next(5);

    // Friday to Monday: one weekday and two weekend days (Saturday and Sunday).
    const search = await api(app, { method: 'GET', url: `/cars?startDate=${day(friday)}&endDate=${day(friday + 3)}` });
    const found = search.body.items.find((car: { id: string }) => car.id === s.car.id);
    expect(found.pricing).toEqual({ days: 3, subtotalMinor: 17_000, depositMinor: 20_000, totalMinor: 37_000 });
    expect(found.weekendPercent).toBe(20);

    const booking = await book(s, friday, friday + 3);
    expect(booking.status).toBe(201);
    expect(booking.body.booking).toMatchObject({ subtotalMinor: 17_000, dailyPriceMinor: 5000 });
    const stored = await pool.query<{ commission_minor: number; owner_share_minor: number }>(
      `SELECT commission_minor, owner_share_minor FROM bookings WHERE id = $1`,
      [booking.body.booking.id],
    );
    expect(stored.rows[0]).toEqual({ commission_minor: 3_400, owner_share_minor: 13_600 });
  });

  it('leaves a rental with no weekend day untouched', async () => {
    const s = await setup();
    await setWeekend(s, 50);
    const monday = next(1);
    const weekdays = await book(s, monday, monday + 4);
    expect(weekdays.body.booking.subtotalMinor).toBe(20_000);
    const search = await api(app, { method: 'GET', url: `/cars?startDate=${day(monday + 10)}&endDate=${day(monday + 12)}` });
    expect(search.body.items[0].pricing.subtotalMinor).toBe(10_000);
  });

  it('works with a cheaper weekend, and with no change at all', async () => {
    const s = await setup();
    const friday = next(5);
    await setWeekend(s, -20);
    expect((await book(s, friday, friday + 3)).body.booking.subtotalMinor).toBe(13_000);

    const other = await setup();
    const sameFriday = next(5);
    expect((await book(other, sameFriday, sameFriday + 3)).body.booking.subtotalMinor).toBe(15_000);
  });

  it('works together with the long-rental discount and a discount code, and the books balance to the owner being paid', async () => {
    const s = await setup();
    await setWeekend(s, 20);
    expect((await api(app, { method: 'PUT', url: `/cars/${s.car.id}/long-stay`, token: s.tokens.owner, body: { weeklyPercent: 10, monthlyPercent: 20 } })).status).toBe(200);

    // A week from a Monday: five weekdays and two weekend days, which is 37,000 before the 10% long-rental discount.
    const monday = next(1);
    const preview = await api(app, { method: 'GET', url: `/cars?startDate=${day(monday)}&endDate=${day(monday + 7)}` });
    expect(preview.body.items[0].pricing.subtotalMinor).toBe(33_300);

    const created = await book(s, monday, monday + 7);
    expect(created.body.booking).toMatchObject({ subtotalMinor: 33_300, longStayDiscountMinor: 3_700 });
    const bookingId = created.body.booking.id as string;
    const stored = await pool.query<{ commission_minor: number; owner_share_minor: number }>(
      `SELECT commission_minor, owner_share_minor FROM bookings WHERE id = $1`,
      [bookingId],
    );
    expect(stored.rows[0]).toEqual({ commission_minor: 6_660, owner_share_minor: 26_640 });

    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect(await ledgerBalances()).toMatchObject({ platform_cash: 53_300, booking_escrow: -33_300, deposit_held: -20_000 });
    expect(await ledgerTotal()).toBe(0);

    // Start the rental to see the owner paid, moving it to today so the hub can hand over.
    await pool.query(`UPDATE bookings SET start_date = current_date, end_date = current_date + 7 WHERE id = $1`, [bookingId]);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${bookingId}/handover`,
          token: s.tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/confirm-receipt`, token: s.tokens.renter })).status).toBe(200);
    const balances = await ledgerBalances();
    expect(balances.owner_payable).toBe(-26_640);
    expect(balances.platform_revenue).toBe(-6_660);
    expect(await ledgerTotal()).toBe(0);

    const receipt = await api(app, { method: 'GET', url: `/bookings/${bookingId}/receipt`, token: s.tokens.renter });
    expect(receipt.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([37_000, -3_700, 20_000]);
    expect(receipt.body.receipt.totalMinor).toBe(53_300);
  });

  it('keeps an existing booking at its price when the weekend price changes later', async () => {
    const s = await setup();
    const friday = next(5);
    const before = await book(s, friday, friday + 3);
    expect(before.body.booking.subtotalMinor).toBe(15_000);
    await setWeekend(s, 100);
    const stored = await pool.query<{ subtotal_minor: number }>(`SELECT subtotal_minor FROM bookings WHERE id = $1`, [before.body.booking.id]);
    expect(stored.rows[0]?.subtotal_minor).toBe(15_000);
    expect((await book(s, friday + 7, friday + 10)).body.booking.subtotalMinor).toBe(25_000);
  });
});

// File: backend/tests/integration/weekend.test.ts
// END OF FILE