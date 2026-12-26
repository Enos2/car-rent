// Project: Via Nostra
// File: backend/tests/integration/promo-codes.test.ts
// Purpose: Tests discount codes through the real API and a real test database: a code
//          lowers what the renter pays while the owner's share stays the same and the
//          ledger balances through payment and release, the receipt shows the discount,
//          the cap and the rounding hold, codes can be previewed, every way a code can be
//          refused works (unknown, switched off, expired, not started, too few days,
//          wrong currency, used up, already used), a use is given back when a booking is
//          cancelled, two people racing for the last use cannot both get it, and only
//          finance staff can create codes.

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

describe.skipIf(!testDatabaseConfigured)('discount codes', () => {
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
    const car2 = await createLiveCar(owner.id, hub.id);
    return {
      owner,
      renter,
      hub,
      car,
      car2,
      tokens: {
        renter: tokenFor(app, renter.id),
        owner: tokenFor(app, owner.id),
        manager: tokenFor(app, manager.id),
        finance: tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id),
        support: tokenFor(app, (await createUser({ roles: ['support_agent'] })).id),
        other: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
      },
    };
  }

  const makeCode = (token: string, body: Record<string, unknown>) =>
    api(app, {
      method: 'POST',
      url: '/admin/promo-codes',
      token,
      body: { kind: 'percent', percent: 15, expiresOn: day(30), ...body },
    });

  const book = (token: string, carId: string, start: number, end: number, promoCode?: string) =>
    api(app, {
      method: 'POST',
      url: '/bookings',
      token,
      body: { carId, startDate: day(start), endDate: day(end), ...(promoCode !== undefined ? { promoCode } : {}) },
    });

  const check = (token: string, carId: string, start: number, end: number, code: string) =>
    api(app, {
      method: 'POST',
      url: '/promo-codes/check',
      token,
      body: { carId, startDate: day(start), endDate: day(end), code },
    });

  // The renter is never sent the commission or the owner's share, so read them from the database.
  async function shares(bookingId: string) {
    const result = await pool.query<{ commission: number; owner: number }>(
      `SELECT commission_minor::int AS commission, owner_share_minor::int AS owner FROM bookings WHERE id = $1`,
      [bookingId],
    );
    return result.rows[0];
  }

  it('lowers the renter\'s price, keeps the owner\'s share, shows on receipts, and keeps the books balanced', async () => {
    const s = await setup();
    expect((await makeCode(s.tokens.finance, { code: 'WELCOME15' })).status).toBe(201);

    // One day starting today, so the hub can hand the car over straight away.
    const created = await book(s.tokens.renter, s.car.id, 0, 1, 'welcome15');
    expect(created.status).toBe(201);
    const booking = created.body.booking;
    expect(booking).toMatchObject({
      discountMinor: 700,
      subtotalMinor: 4300,
      depositMinor: 20000,
      promoCode: 'WELCOME15',
    });
    expect(await shares(booking.id)).toEqual({ commission: 300, owner: 4000 });
    expect(created.body.payment.amountDueMinor).toBe(24300);

    expect((await api(app, { method: 'POST', url: `/bookings/${booking.id}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect(await ledgerBalances()).toMatchObject({ platform_cash: 24300, booking_escrow: -4300, deposit_held: -20000 });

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
    expect(balances.owner_payable).toBe(-4000);
    expect(balances.platform_revenue).toBe(-300);
    expect(balances.booking_escrow ?? 0).toBe(0);
    expect(await ledgerTotal()).toBe(0);

    const receipt = await api(app, { method: 'GET', url: `/bookings/${booking.id}/receipt`, token: s.tokens.renter });
    expect(receipt.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([5000, -700, 20000]);
    expect(receipt.body.receipt.lines[1].label).toContain('WELCOME15');
    expect(receipt.body.receipt.totalMinor).toBe(24300);

    // The owner still sees their full price and full commission.
    const statement = await api(app, { method: 'GET', url: `/bookings/${booking.id}/owner-statement`, token: s.tokens.owner });
    expect(statement.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([5000, -1000]);
    expect(statement.body.receipt.totalMinor).toBe(4000);
  });

  it('takes a fixed amount off, and never more than the commission leaves room for', async () => {
    const s = await setup();
    await makeCode(s.tokens.finance, { code: 'SAVE300', kind: 'fixed', percent: undefined, amountMinor: 300, currency: 'USD' });
    await makeCode(s.tokens.finance, { code: 'HUGE5000', kind: 'fixed', percent: undefined, amountMinor: 500_000, currency: 'USD' });

    const small = await book(s.tokens.renter, s.car.id, 3, 4, 'SAVE300');
    expect(small.body.booking).toMatchObject({ discountMinor: 300, subtotalMinor: 4700 });
    expect(await shares(small.body.booking.id)).toEqual({ commission: 700, owner: 4000 });

    const huge = await book(s.tokens.other, s.car.id, 6, 7, 'HUGE5000');
    expect(huge.body.booking).toMatchObject({ discountMinor: 900, subtotalMinor: 4100 });
    expect(await shares(huge.body.booking.id)).toEqual({ commission: 100, owner: 4000 });
  });

  it('books without a code exactly as before', async () => {
    const s = await setup();
    const plain = await book(s.tokens.renter, s.car.id, 3, 4);
    expect(plain.body.booking).toMatchObject({ discountMinor: 0, subtotalMinor: 5000, promoCode: null });
    expect(await shares(plain.body.booking.id)).toEqual({ commission: 1000, owner: 4000 });
    const blank = await book(s.tokens.other, s.car.id, 6, 7, '   ');
    expect(blank.status).toBe(201);
  });

  it('shows what a code saves before booking, in any letter case', async () => {
    const s = await setup();
    await makeCode(s.tokens.finance, { code: 'WELCOME15' });
    const ok = await check(s.tokens.renter, s.car.id, 3, 4, 'welcome15');
    expect(ok.body).toMatchObject({ valid: true, code: 'WELCOME15', discountMinor: 700, subtotalMinor: 4300, totalMinor: 24300 });

    const bad = await check(s.tokens.renter, s.car.id, 3, 4, 'NOSUCHCODE');
    expect(bad.body).toEqual({ valid: false, message: 'This code is not valid.' });
    expect((await api(app, { method: 'POST', url: '/promo-codes/check', body: { carId: s.car.id, startDate: day(3), endDate: day(4), code: 'X' } })).status).toBe(401);
  });

  it('refuses a code that is switched off, expired, not started, too short a rental, or the wrong currency', async () => {
    const s = await setup();
    const made = await makeCode(s.tokens.finance, { code: 'OFFCODE' });
    await api(app, { method: 'PATCH', url: `/admin/promo-codes/${made.body.id}/active`, token: s.tokens.finance, body: { active: false } });
    expect((await book(s.tokens.renter, s.car.id, 3, 4, 'OFFCODE')).body.message).toBe('This code is not valid.');

    await makeCode(s.tokens.finance, { code: 'OLDCODE' });
    await pool.query(`UPDATE promo_codes SET starts_at = now() - interval '10 days', expires_at = now() - interval '1 day' WHERE code = 'OLDCODE'`);
    expect((await book(s.tokens.renter, s.car.id, 3, 4, 'OLDCODE')).body.message).toBe('This code has expired.');

    await makeCode(s.tokens.finance, { code: 'SOONCODE', startsOn: day(5), expiresOn: day(20) });
    expect((await book(s.tokens.renter, s.car.id, 3, 4, 'SOONCODE')).body.message).toBe('This code is not valid yet.');

    await makeCode(s.tokens.finance, { code: 'LONGONLY', minDays: 3 });
    expect((await book(s.tokens.renter, s.car.id, 3, 4, 'LONGONLY')).body.message).toContain('at least 3 days');
    expect((await book(s.tokens.renter, s.car.id, 3, 6, 'LONGONLY')).status).toBe(201);

    await makeCode(s.tokens.finance, { code: 'SHILLINGS', kind: 'fixed', percent: undefined, amountMinor: 30_000, currency: 'KES' });
    expect((await book(s.tokens.other, s.car.id, 10, 11, 'SHILLINGS')).body.message).toBe('This code only works for rentals in KES.');
  });

  it('allows one use per person, and gives the use back when the booking is cancelled', async () => {
    const s = await setup();
    await makeCode(s.tokens.finance, { code: 'ONCEEACH' });
    const first = await book(s.tokens.renter, s.car.id, 3, 4, 'ONCEEACH');
    expect(first.status).toBe(201);

    const again = await book(s.tokens.renter, s.car.id, 6, 7, 'ONCEEACH');
    expect(again.status).toBe(400);
    expect(again.body.message).toBe('You have already used this code.');

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${first.body.booking.id}/cancel`,
      token: s.tokens.renter,
      body: { reason: 'Changed my plans' },
    });
    expect(cancelled.status).toBe(200);
    expect((await book(s.tokens.renter, s.car.id, 6, 7, 'ONCEEACH')).status).toBe(201);
  });

  it('stops a code at its limit, even when two people ask for the last use at the same moment', async () => {
    const s = await setup();
    await makeCode(s.tokens.finance, { code: 'LASTONE', maxUses: 1 });

    const results = await Promise.all([
      book(s.tokens.renter, s.car.id, 3, 4, 'LASTONE'),
      book(s.tokens.other, s.car2.id, 3, 4, 'LASTONE'),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);
    const refused = results.find((result) => result.status === 400);
    expect(refused?.body.message).toBe('This code has been used up.');

    const used = await pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM promo_redemptions`);
    expect(used.rows[0]?.count).toBe(1);
  });

  it('can be created and switched only by finance staff, with sensible checks', async () => {
    const s = await setup();
    expect((await makeCode(s.tokens.support, { code: 'SUPPORT1' })).status).toBe(403);
    expect((await makeCode(s.tokens.renter, { code: 'RENTER01' })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/admin/promo-codes', token: s.tokens.renter })).status).toBe(403);

    expect((await makeCode(s.tokens.finance, { code: 'abc' })).status).toBe(400);
    expect((await makeCode(s.tokens.finance, { code: 'WAYTOOBIG', percent: 40 })).status).toBe(400);
    expect((await makeCode(s.tokens.finance, { code: 'FIXEDNOCUR', kind: 'fixed', percent: undefined, amountMinor: 500 })).status).toBe(400);
    expect((await makeCode(s.tokens.finance, { code: 'ODDCENTS', kind: 'fixed', percent: undefined, amountMinor: 550, currency: 'KES' })).status).toBe(400);
    expect((await makeCode(s.tokens.finance, { code: 'BACKWARDS', startsOn: day(10), expiresOn: day(5) })).status).toBe(400);

    expect((await makeCode(s.tokens.finance, { code: 'ONLYONE1' })).status).toBe(201);
    expect((await makeCode(s.tokens.finance, { code: 'onlyone1' })).status).toBe(409);

    const list = await api(app, { method: 'GET', url: '/admin/promo-codes', token: s.tokens.finance });
    expect(list.status).toBe(200);
    expect(list.body.items[0]).toMatchObject({ code: 'ONLYONE1', used: 0, active: true, percentBps: 1500 });

    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'promo_code.created'`);
    expect(audit.rowCount).toBe(1);
  });
});

// File: backend/tests/integration/promo-codes.test.ts
// END OF FILE