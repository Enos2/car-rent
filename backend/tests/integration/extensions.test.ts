// Project: Via Nostra
// File: backend/tests/integration/extensions.test.ts
// Purpose: Tests extending a rental through the real API and a real test database, paid at
//          once: the price is worked out for the extra days, the booking grows (dates, days
//          and totals), the owner is paid straight away at the booking's commission rate,
//          the ledger stays balanced all the way to the return and the deposit, the receipt
//          shows the new total, and every rule holds (only while the renter has the car, a
//          later date, the car's maximum days, nobody else's bookings or blocks in the
//          way, only the renter).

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

describe.skipIf(!testDatabaseConfigured)('extending a rental', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  // A 2-day rental starting today, paid, handed over and confirmed, so the renter has the car.
  async function rental() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const car = await createLiveCar(owner.id, hub.id);
    const tokens = {
      renter: tokenFor(app, renter.id),
      owner: tokenFor(app, owner.id),
      manager: tokenFor(app, manager.id),
      other: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: day(0), endDate: day(2) },
    });
    expect(created.status).toBe(201);
    const id = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: tokens.renter })).status).toBe(200);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${id}/handover`,
          token: tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/confirm-receipt`, token: tokens.renter })).status).toBe(200);
    return { id, car, owner, renter, tokens };
  }
  type Rental = Awaited<ReturnType<typeof rental>>;

  const quote = (s: Rental, end: number, token = s.tokens.renter) =>
    api(app, { method: 'POST', url: `/bookings/${s.id}/extension-quote`, token, body: { newEndDate: day(end) } });
  const extend = (s: Rental, end: number, token = s.tokens.renter) =>
    api(app, { method: 'POST', url: `/bookings/${s.id}/extend`, token, body: { newEndDate: day(end) } });

  async function row(id: string) {
    const result = await pool.query<{ endDate: string; days: number; subtotal: number; commission: number; share: number }>(
      `SELECT to_char(end_date, 'YYYY-MM-DD') AS "endDate", days::int AS days, subtotal_minor AS subtotal,
              commission_minor AS commission, owner_share_minor AS share FROM bookings WHERE id = $1`,
      [id],
    );
    return result.rows[0];
  }

  it('works out the price of the extra days without showing the commission', async () => {
    const s = await rental();
    const result = await quote(s, 5);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      ok: true,
      oldEndDate: day(2),
      newEndDate: day(5),
      extraDays: 3,
      amountMinor: 15_000,
      currency: 'USD',
      newTotalDays: 5,
    });
    expect(await row(s.id)).toMatchObject({ endDate: day(2), days: 2 });
  });

  it('extends at once: the booking grows, the owner is paid, and the books balance', async () => {
    const s = await rental();
    const before = await ledgerBalances();
    expect(before).toMatchObject({ platform_cash: 30_000, owner_payable: -8_000, platform_revenue: -2_000, deposit_held: -20_000 });

    const done = await extend(s, 5);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'paid', extension: { extraDays: 3, amountMinor: 15_000, newTotalDays: 5 } });

    expect(await row(s.id)).toEqual({ endDate: day(5), days: 5, subtotal: 25_000, commission: 5_000, share: 20_000 });
    const after = await ledgerBalances();
    expect(after).toMatchObject({ platform_cash: 45_000, owner_payable: -20_000, platform_revenue: -5_000, deposit_held: -20_000 });
    expect(after.booking_escrow ?? 0).toBe(0);
    expect(await ledgerTotal()).toBe(0);

    const owner = await pool.query(`SELECT 1 FROM notifications WHERE user_id = $1 AND title = 'The rental of your car was extended'`, [s.owner.id]);
    expect(owner.rowCount).toBe(1);

    // The dates are blocked for other people, and the receipt shows the new total.
    const availability = await api(app, { method: 'GET', url: `/cars/${s.car.id}/availability` });
    expect(availability.body.blocked).toContainEqual({ startDate: day(0), endDate: day(5) });
    const receipt = await api(app, { method: 'GET', url: `/bookings/${s.id}/receipt`, token: s.tokens.renter });
    expect(receipt.body.receipt.totalMinor).toBe(45_000);
    expect(receipt.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([25_000, 20_000]);
  });

  it('can be extended again, shows each extension to both people, and the return still settles the deposit', async () => {
    const s = await rental();
    expect((await extend(s, 4)).status).toBe(200);
    expect((await extend(s, 6)).status).toBe(200);
    expect(await row(s.id)).toMatchObject({ endDate: day(6), days: 6, subtotal: 30_000 });

    const asRenter = await api(app, { method: 'GET', url: `/bookings/${s.id}/extensions`, token: s.tokens.renter });
    expect(asRenter.body.items.map((item: { amountMinor: number; status: string }) => [item.amountMinor, item.status])).toEqual([
      [10_000, 'paid'],
      [10_000, 'paid'],
    ]);
    const asOwner = await api(app, { method: 'GET', url: `/bookings/${s.id}/extensions`, token: s.tokens.owner });
    expect(asOwner.body.items[0].amountMinor).toBe(8_000);
    expect((await api(app, { method: 'GET', url: `/bookings/${s.id}/extensions`, token: s.tokens.other })).status).toBe(404);

    const returned = await api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.id}/return`,
      token: s.tokens.manager,
      body: { odometerKm: 1500, fuelLevelPercent: 60, notes: 'Returned at the hub', deductionMinor: 0 },
    });
    expect(returned.status).toBe(200);
    const balances = await ledgerBalances();
    expect(balances.deposit_held ?? 0).toBe(0);
    expect(await ledgerTotal()).toBe(0);
  });

  it('only extends while the renter has the car, to a later date, for the renter alone', async () => {
    const s = await rental();
    expect((await extend(s, 2)).status).toBe(400);
    expect((await extend(s, 1)).status).toBe(400);
    expect((await extend(s, 5, s.tokens.owner)).status).toBe(404);
    expect((await extend(s, 5, s.tokens.other)).status).toBe(404);
    expect((await api(app, { method: 'POST', url: `/bookings/${s.id}/extend`, body: { newEndDate: day(5) } })).status).toBe(401);
    expect((await api(app, { method: 'POST', url: `/bookings/${s.id}/extend`, token: s.tokens.renter, body: { newEndDate: 'soon' } })).status).toBe(400);

    // Not yet in progress: a paid booking that has not started.
    const waiting = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.other,
      body: { carId: s.car.id, startDate: day(10), endDate: day(11) },
    });
    const waitingId = waiting.body.booking.id as string;
    await api(app, { method: 'POST', url: `/bookings/${waitingId}/pay`, token: s.tokens.other });
    const early = await api(app, { method: 'POST', url: `/bookings/${waitingId}/extend`, token: s.tokens.other, body: { newEndDate: day(12) } });
    expect(early.status).toBe(409);
    expect(early.body.message).toContain('received');
    const earlyQuote = await api(app, { method: 'POST', url: `/bookings/${waitingId}/extension-quote`, token: s.tokens.other, body: { newEndDate: day(12) } });
    expect(earlyQuote.body.ok).toBe(false);
  });

  it('respects the car\'s maximum days', async () => {
    const s = await rental();
    await pool.query(`UPDATE cars SET max_rental_days = 4 WHERE id = $1`, [s.car.id]);
    const tooLong = await extend(s, 6);
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.message).toContain('at most 4 days');
    expect((await extend(s, 4)).status).toBe(200);
  });

  it('keeps out of the way of other bookings and the owner\'s blocks, and says how far it can go', async () => {
    const s = await rental();
    const next = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.other,
      body: { carId: s.car.id, startDate: day(3), endDate: day(4) },
    });
    expect(next.status).toBe(201);

    const blocked = await extend(s, 5);
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toContain(`The latest return date you can choose is ${day(3)}`);
    expect((await quote(s, 5)).body).toMatchObject({ ok: false });
    expect((await extend(s, 3)).status).toBe(200);
    expect(await ledgerTotal()).toBe(0);

    // Someone starts exactly when the rental now ends: no more days are possible.
    const stuck = await extend(s, 4);
    expect(stuck.status).toBe(409);
    expect(stuck.body.message).toContain('cannot be extended');
  });

  it('is stopped by an owner\'s block too', async () => {
    const s = await rental();
    expect((await api(app, { method: 'POST', url: `/cars/${s.car.id}/blocks`, token: s.tokens.owner, body: { startDate: day(3), endDate: day(6) } })).status).toBe(201);
    expect((await extend(s, 5)).status).toBe(409);
    expect((await extend(s, 3)).status).toBe(200);
  });
});

// File: backend/tests/integration/extensions.test.ts
// END OF FILE