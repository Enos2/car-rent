// Project: Via Nostra
// File: backend/tests/integration/late-fees.test.ts
// Purpose: Tests late-return fees through the real API and a real test database: how late a
//          rental is and what the fee is so far (never more than the deposit), the return
//          takes the late fee from the deposit for the owner by default, the staff member may
//          reduce or waive it only with a reason and never raise it, a damage deduction and the
//          late fee together never exceed the deposit, the receipt and the owner's statement
//          show the late fee on its own line, the renter is told, the overdue list for staff,
//          the overdue reminder names the fee, and the books balance throughout.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBookingReminders } from '../../src/bookings/reminders.js';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { nairobiToday } from '../../src/late/fees.js';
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

describe.skipIf(!testDatabaseConfigured)('late-return fees', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // A 2-day rental that the renter has (paid, handed over, confirmed), moved so that it should
  // have ended `lateDays` days ago. A car costs 5000 a day with a 20000 deposit.
  async function rental(lateDays: number) {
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
      support: tokenFor(app, (await createUser({ roles: ['support_agent'] })).id),
      stranger: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 2) },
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

    const end = addDaysIso(nairobiToday(), -lateDays);
    await pool.query(`UPDATE bookings SET start_date = $2::date, end_date = $3::date WHERE id = $1`, [id, addDaysIso(end, -2), end]);
    return { id, renter, owner, tokens };
  }
  type Rental = Awaited<ReturnType<typeof rental>>;

  const giveBack = (s: Rental, extra: Record<string, unknown> = {}, token = s.tokens.manager) =>
    api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.id}/return`,
      token,
      body: { odometerKm: 1500, fuelLevelPercent: 60, notes: 'Returned at the hub', ...extra },
    });

  async function stored(id: string) {
    const result = await pool.query<{ deduction: number; late: number; reason: string | null; status: string }>(
      `SELECT deposit_deduction_minor AS deduction, late_fee_minor AS late, deduction_reason AS reason, status::text AS status
       FROM bookings WHERE id = $1`,
      [id],
    );
    return result.rows[0];
  }

  it('shows how late a rental is and what the fee is so far, never more than the deposit', async () => {
    const two = await rental(2);
    for (const token of [two.tokens.renter, two.tokens.owner]) {
      const info = await api(app, { method: 'GET', url: `/bookings/${two.id}/late-fee`, token });
      expect(info.status).toBe(200);
      expect(info.body).toMatchObject({ lateDays: 2, feePerDayMinor: 7500, accruedMinor: 15_000, maxChargeMinor: 15_000, currency: 'USD' });
    }
    const asStaff = await api(app, { method: 'GET', url: `/admin/bookings/${two.id}/late-fee`, token: two.tokens.support });
    expect(asStaff.body).toMatchObject({ lateDays: 2, maxChargeMinor: 15_000 });
    expect((await api(app, { method: 'GET', url: `/bookings/${two.id}/late-fee`, token: two.tokens.stranger })).status).toBe(404);
    expect((await api(app, { method: 'GET', url: `/admin/bookings/${two.id}/late-fee`, token: two.tokens.renter })).status).toBe(403);

    const five = await rental(5);
    expect((await api(app, { method: 'GET', url: `/bookings/${five.id}/late-fee`, token: five.tokens.renter })).body).toMatchObject({
      lateDays: 5,
      accruedMinor: 37_500,
      maxChargeMinor: 20_000,
    });

    const onTime = await rental(0);
    expect((await api(app, { method: 'GET', url: `/bookings/${onTime.id}/late-fee`, token: onTime.tokens.renter })).body).toMatchObject({
      lateDays: 0,
      accruedMinor: 0,
      maxChargeMinor: 0,
    });
  });

  it('takes the late fee from the deposit for the owner by default, and the books balance', async () => {
    const s = await rental(2);
    const returned = await giveBack(s);
    expect(returned.status).toBe(200);
    expect(returned.body.depositRefundedMinor).toBe(5_000);

    expect(await stored(s.id)).toMatchObject({ deduction: 15_000, late: 15_000, status: 'completed' });
    expect((await stored(s.id))?.reason).toContain('Late return');
    const balances = await ledgerBalances();
    expect(balances).toMatchObject({ platform_cash: 25_000, owner_payable: -23_000, platform_revenue: -2_000 });
    expect(balances.deposit_held ?? 0).toBe(0);
    expect(await ledgerTotal()).toBe(0);

    const told = await pool.query<{ body: string }>(
      `SELECT body FROM notifications WHERE user_id = $1 AND title = 'Part of your deposit was kept'`,
      [s.renter.id],
    );
    expect(told.rowCount).toBe(1);
    expect(told.rows[0]?.body).toContain('150.00');

    // The receipt and the owner's statement show the late fee on its own line.
    const statement = await api(app, { method: 'GET', url: `/bookings/${s.id}/owner-statement`, token: s.tokens.owner });
    expect(statement.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([10_000, -2_000, 15_000]);
    expect(statement.body.receipt.lines[2].label).toContain('Late');
    expect(statement.body.receipt.totalMinor).toBe(23_000);
    const receipt = await api(app, { method: 'GET', url: `/bookings/${s.id}/receipt`, token: s.tokens.renter });
    expect(receipt.body.receipt.notes.some((note: string) => note.includes('late-return fee'))).toBe(true);
  });

  it('lets staff reduce or waive the late fee only with a reason, and never raise it', async () => {
    const a = await rental(2);
    const noReason = await giveBack(a, { lateFeeMinor: 0 });
    expect(noReason.status).toBe(400);
    expect((await stored(a.id))?.status).toBe('in_progress');
    const waived = await giveBack(a, { lateFeeMinor: 0, lateFeeNote: 'The renter was held up by a hub delay' });
    expect(waived.status).toBe(200);
    expect(waived.body.depositRefundedMinor).toBe(20_000);
    expect(await stored(a.id)).toMatchObject({ deduction: 0, late: 0 });
    expect(await ledgerTotal()).toBe(0);

    const b = await rental(2);
    const partial = await giveBack(b, { lateFeeMinor: 5_000, lateFeeNote: 'First time, so half the fee' });
    expect(partial.status).toBe(200);
    expect(partial.body.depositRefundedMinor).toBe(15_000);
    expect(await stored(b.id)).toMatchObject({ deduction: 5_000, late: 5_000 });
    expect((await stored(b.id))?.reason).toContain('reduced');

    const c = await rental(2);
    expect((await giveBack(c, { lateFeeMinor: 15_001 })).status).toBe(400);
    expect((await giveBack(c, { lateFeeMinor: 15_000 })).status).toBe(200);
  });

  it('has no late fee on a return that is on time, and refuses one that was asked for', async () => {
    const s = await rental(0);
    expect((await giveBack(s, { lateFeeMinor: 100 })).status).toBe(400);
    const returned = await giveBack(s);
    expect(returned.status).toBe(200);
    expect(returned.body.depositRefundedMinor).toBe(20_000);
    expect(await stored(s.id)).toMatchObject({ deduction: 0, late: 0 });
  });

  it('keeps a damage deduction and the late fee together within the deposit', async () => {
    const s = await rental(5);
    const returned = await giveBack(s, { deductionMinor: 10_000, deductionReason: 'Dented front door' });
    expect(returned.status).toBe(200);
    expect(returned.body.depositRefundedMinor).toBe(0);
    expect(await stored(s.id)).toMatchObject({ deduction: 20_000, late: 10_000 });
    const reason = (await stored(s.id))?.reason ?? '';
    expect(reason).toContain('Late return');
    expect(reason).toContain('Dented front door');
    expect(await ledgerTotal()).toBe(0);

    const statement = await api(app, { method: 'GET', url: `/bookings/${s.id}/owner-statement`, token: s.tokens.owner });
    expect(statement.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([10_000, -2_000, 10_000, 10_000]);

    const tooMuch = await rental(2);
    expect((await giveBack(tooMuch, { deductionMinor: 10_000, deductionReason: 'Dented door', lateFeeMinor: 15_000 })).status).toBe(400);
    expect((await giveBack(tooMuch, { deductionMinor: 20_001, deductionReason: 'Dented door' })).status).toBe(400);
  });

  it('lists the overdue returns for staff', async () => {
    const s = await rental(2);
    const list = await api(app, { method: 'GET', url: '/admin/overdue', token: s.tokens.support });
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: s.id, lateDays: 2, accruedMinor: 15_000, maxChargeMinor: 15_000, currency: 'USD' });
    expect((await api(app, { method: 'GET', url: '/admin/overdue', token: s.tokens.renter })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/admin/overdue' })).status).toBe(401);

    await giveBack(s);
    expect((await api(app, { method: 'GET', url: '/admin/overdue', token: s.tokens.support })).body.items).toHaveLength(0);
  });

  it('tells the renter the late fee in the overdue reminder, once', async () => {
    const s = await rental(2);
    const first = await runBookingReminders();
    expect(first.overdue).toBe(1);
    const note = await pool.query<{ body: string }>(
      `SELECT body FROM notifications WHERE user_id = $1 AND title = 'Your rental has ended'`,
      [s.renter.id],
    );
    expect(note.rowCount).toBe(1);
    expect(note.rows[0]?.body).toContain('75.00');
    expect(note.rows[0]?.body).toContain('Late returns may be charged');
    expect((await runBookingReminders()).overdue).toBe(0);
  });
});

// File: backend/tests/integration/late-fees.test.ts
// END OF FILE