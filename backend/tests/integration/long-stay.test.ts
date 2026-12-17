// Project: Via Nostra
// File: backend/tests/integration/long-stay.test.ts
// Purpose: Tests long-rental discounts through the real API and a real test database: the
//          owner sets them (with the rules on size and order), anyone can see them, a search
//          and a booking give the discounted price, the owner earns on the discounted price
//          and the commission follows it, the books balance through payment and release, the
//          receipt and the owner's statement show the discount, a discount code works on top,
//          short rentals and existing bookings are untouched, and only the owner can change it.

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

describe.skipIf(!testDatabaseConfigured)('long-rental discounts', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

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
        finance: tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id),
        stranger: tokenFor(app, (await createUser({ roles: ['owner'] })).id),
      },
    };
  }
  type Scenario = Awaited<ReturnType<typeof setup>>;

  const setTiers = (s: Scenario, weeklyPercent: number, monthlyPercent: number, token = s.tokens.owner) =>
    api(app, { method: 'PUT', url: `/cars/${s.car.id}/long-stay`, token, body: { weeklyPercent, monthlyPercent } });

  const book = (s: Scenario, start: number, end: number, promoCode?: string) =>
    api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId: s.car.id, startDate: day(start), endDate: day(end), ...(promoCode ? { promoCode } : {}) },
    });

  it('lets the owner set the discounts, anyone see them, and nobody else change them', async () => {
    const s = await setup();
    expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/long-stay` })).body).toEqual({ weeklyPercent: 0, monthlyPercent: 0 });

    expect((await setTiers(s, 10, 20)).status).toBe(200);
    expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/long-stay` })).body).toEqual({ weeklyPercent: 10, monthlyPercent: 20 });

    expect((await setTiers(s, 10, 20, s.tokens.stranger)).status).toBe(404);
    expect((await setTiers(s, 10, 20, s.tokens.renter)).status).toBe(404);
    expect((await api(app, { method: 'PUT', url: `/cars/${s.car.id}/long-stay`, body: { weeklyPercent: 1, monthlyPercent: 2 } })).status).toBe(401);
    expect((await api(app, { method: 'GET', url: '/cars/00000000-0000-4000-8000-000000000000/long-stay' })).status).toBe(404);

    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'car.long_stay_changed'`);
    expect(audit.rowCount).toBe(1);
  });

  it('refuses discounts that are too big, not whole, or in the wrong order', async () => {
    const s = await setup();
    expect((await setTiers(s, 51, 51)).status).toBe(400);
    expect((await setTiers(s, -1, 10)).status).toBe(400);
    expect((await setTiers(s, 10, 5)).status).toBe(400);
    expect((await api(app, { method: 'PUT', url: `/cars/${s.car.id}/long-stay`, token: s.tokens.owner, body: { weeklyPercent: 2.5, monthlyPercent: 10 } })).status).toBe(400);
    expect((await api(app, { method: 'PUT', url: `/cars/${s.car.id}/long-stay`, token: s.tokens.owner, body: { weeklyPercent: 10 } })).status).toBe(400);
    expect((await setTiers(s, 0, 0)).status).toBe(200);
    expect((await setTiers(s, 50, 50)).status).toBe(200);
  });

  it('shows the discounted price in a search, and not for a short rental', async () => {
    const s = await setup();
    await setTiers(s, 10, 20);

    const week = await api(app, { method: 'GET', url: `/cars?startDate=${day(3)}&endDate=${day(10)}` });
    const weekCar = week.body.items.find((car: { id: string }) => car.id === s.car.id);
    expect(weekCar.pricing).toEqual({ days: 7, subtotalMinor: 31_500, depositMinor: 20_000, totalMinor: 51_500 });
    expect(weekCar.longStayPercent).toBe(10);

    const short = await api(app, { method: 'GET', url: `/cars?startDate=${day(3)}&endDate=${day(9)}` });
    const shortCar = short.body.items.find((car: { id: string }) => car.id === s.car.id);
    expect(shortCar.pricing.subtotalMinor).toBe(30_000);
    expect(shortCar.longStayPercent).toBeUndefined();

    const month = await api(app, { method: 'GET', url: `/cars?startDate=${day(3)}&endDate=${day(31)}` });
    expect(month.body.items.find((car: { id: string }) => car.id === s.car.id).pricing.subtotalMinor).toBe(112_000);
  });

  it('books at the discounted price, with the commission following it, and the books balance to the owner being paid', async () => {
    const s = await setup();
    await setTiers(s, 10, 20);

    // Starts today so the hub can hand the car over.
    const created = await book(s, 0, 7);
    expect(created.status).toBe(201);
    const booking = created.body.booking;
    expect(booking).toMatchObject({
      subtotalMinor: 31_500,
      depositMinor: 20_000,
      longStayDiscountMinor: 3_500,
      discountMinor: 0,
      dailyPriceMinor: 5000,
    });
    expect(created.body.payment.amountDueMinor).toBe(51_500);
    const stored = await pool.query<{ commission_minor: number; owner_share_minor: number }>(
      `SELECT commission_minor, owner_share_minor FROM bookings WHERE id = $1`,
      [booking.id],
    );
    expect(stored.rows[0]).toEqual({ commission_minor: 6_300, owner_share_minor: 25_200 });

    expect((await api(app, { method: 'POST', url: `/bookings/${booking.id}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect(await ledgerBalances()).toMatchObject({ platform_cash: 51_500, booking_escrow: -31_500, deposit_held: -20_000 });
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${booking.id}/handover`,
          token: s.tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${booking.id}/confirm-receipt`, token: s.tokens.renter })).status).toBe(200);

    const balances = await ledgerBalances();
    expect(balances.owner_payable).toBe(-25_200);
    expect(balances.platform_revenue).toBe(-6_300);
    expect(balances.booking_escrow ?? 0).toBe(0);
    expect(await ledgerTotal()).toBe(0);

    // The receipt shows the full price, the discount and the deposit; the owner's statement shows the discount too.
    const receipt = await api(app, { method: 'GET', url: `/bookings/${booking.id}/receipt`, token: s.tokens.renter });
    expect(receipt.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([35_000, -3_500, 20_000]);
    expect(receipt.body.receipt.lines[1].label).toContain('10%');
    expect(receipt.body.receipt.totalMinor).toBe(51_500);
    const statement = await api(app, { method: 'GET', url: `/bookings/${booking.id}/owner-statement`, token: s.tokens.owner });
    expect(statement.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([35_000, -3_500, -6_300]);
    expect(statement.body.receipt.totalMinor).toBe(25_200);
  });

  it('does not touch a short rental, or a booking made before the discount was offered', async () => {
    const s = await setup();
    const before = await book(s, 20, 27);
    expect(before.body.booking).toMatchObject({ subtotalMinor: 35_000, longStayDiscountMinor: 0 });

    await setTiers(s, 10, 20);
    const short = await book(s, 3, 9);
    expect(short.body.booking).toMatchObject({ subtotalMinor: 30_000, longStayDiscountMinor: 0 });
    const stillOld = await pool.query<{ subtotal_minor: number }>(`SELECT subtotal_minor FROM bookings WHERE id = $1`, [before.body.booking.id]);
    expect(stillOld.rows[0]?.subtotal_minor).toBe(35_000);
  });

  it('works together with a discount code, which comes out of the commission', async () => {
    const s = await setup();
    await setTiers(s, 10, 20);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: '/admin/promo-codes',
          token: s.tokens.finance,
          body: { code: 'SAVE300', kind: 'fixed', amountMinor: 300, currency: 'USD', expiresOn: day(30) },
        })
      ).status,
    ).toBe(201);

    const preview = await api(app, {
      method: 'POST',
      url: '/promo-codes/check',
      token: s.tokens.renter,
      body: { carId: s.car.id, startDate: day(3), endDate: day(10), code: 'SAVE300' },
    });
    expect(preview.body).toMatchObject({ valid: true, discountMinor: 300, subtotalMinor: 31_200, totalMinor: 51_200 });

    const created = await book(s, 3, 10, 'SAVE300');
    expect(created.body.booking).toMatchObject({ subtotalMinor: 31_200, longStayDiscountMinor: 3_500, discountMinor: 300 });
    const stored = await pool.query<{ commission_minor: number; owner_share_minor: number }>(
      `SELECT commission_minor, owner_share_minor FROM bookings WHERE id = $1`,
      [created.body.booking.id],
    );
    expect(stored.rows[0]).toEqual({ commission_minor: 6_000, owner_share_minor: 25_200 });

    expect((await api(app, { method: 'POST', url: `/bookings/${created.body.booking.id}/pay`, token: s.tokens.renter })).status).toBe(200);
    const receipt = await api(app, { method: 'GET', url: `/bookings/${created.body.booking.id}/receipt`, token: s.tokens.renter });
    expect(receipt.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([35_000, -3_500, -300, 20_000]);
    expect(receipt.body.receipt.totalMinor).toBe(51_200);
    expect(await ledgerTotal()).toBe(0);
  });
});

// File: backend/tests/integration/long-stay.test.ts
// END OF FILE