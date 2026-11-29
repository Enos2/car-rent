// Project: Via Nostra
// File: backend/tests/integration/money-flow.test.ts
// Purpose: Tests the whole money journey through the real API and a real test
//          database: booking, payment, hand-over, confirming receipt, return with a
//          damage deduction and payout; double-booking; cancellation refunds; and
//          unpaid bookings running out of time. After each step the ledger must hold
//          exactly the right amounts and always add up to zero.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expireStaleBookings } from '../../src/bookings/repository.js';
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
  ledgerTransactionCount,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('money flow', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // A renter, an owner, a hub manager, a finance admin, a hub and one live car
  // (5,000 per day, 20,000 deposit).
  async function scenario() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hubManager = await createUser({ roles: ['hub_manager'] });
    const finance = await createUser({ roles: ['finance_admin'] });
    const hub = await createHub();
    await assignStaff(hub.id, hubManager.id);
    const car = await createLiveCar(owner.id, hub.id);
    return {
      renter,
      owner,
      car,
      tokens: {
        renter: tokenFor(app, renter.id),
        owner: tokenFor(app, owner.id),
        hubManager: tokenFor(app, hubManager.id),
        finance: tokenFor(app, finance.id),
      },
    };
  }

  function book(token: string, carId: string, startOffset: number, days = 1) {
    const startDate = addDaysIso(todayIso(), startOffset);
    return api(app, {
      method: 'POST',
      url: '/bookings',
      token,
      body: { carId, startDate, endDate: addDaysIso(startDate, days) },
    });
  }

  it('moves money only at the right moments through a full rental', async () => {
    const s = await scenario();

    // Booking: price worked out, no money moves, the renter never sees the commission.
    const created = await book(s.tokens.renter, s.car.id, 0);
    expect(created.status).toBe(201);
    const booking = created.body.booking;
    const bookingId = booking.id as string;
    expect(booking.status).toBe('pending_payment');
    expect(booking.subtotalMinor).toBe(5000);
    expect(booking.depositMinor).toBe(20000);
    expect(booking.commissionMinor).toBeUndefined();
    expect(await ledgerTransactionCount()).toBe(0);

    // Payment: the platform holds the rental price and the deposit.
    const paid = await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: s.tokens.renter });
    expect(paid.status).toBe(200);
    expect(paid.body.booking.status).toBe('confirmed');
    const afterPayment = { platform_cash: 25000, booking_escrow: -5000, deposit_held: -20000 };
    expect(await ledgerBalances()).toEqual(afterPayment);
    expect(await ledgerTotal()).toBe(0);

    // Hand-over by the hub manager: the car moves, the money does not.
    const handedOver = await api(app, {
      method: 'POST',
      url: `/admin/bookings/${bookingId}/handover`,
      token: s.tokens.hubManager,
      body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
    });
    expect(handedOver.status).toBe(200);
    expect(handedOver.body.booking.status).toBe('handed_over');
    expect(await ledgerBalances()).toEqual(afterPayment);

    // The renter confirms receipt: now the owner's share is released and the commission taken.
    const confirmed = await api(app, {
      method: 'POST',
      url: `/bookings/${bookingId}/confirm-receipt`,
      token: s.tokens.renter,
    });
    expect(confirmed.status).toBe(200);
    expect(await ledgerBalances()).toEqual({
      platform_cash: 25000,
      booking_escrow: 0,
      deposit_held: -20000,
      owner_payable: -4000,
      platform_revenue: -1000,
    });

    // Return with a damage deduction: the rest of the deposit goes back to the renter.
    const returned = await api(app, {
      method: 'POST',
      url: `/admin/bookings/${bookingId}/return`,
      token: s.tokens.hubManager,
      body: {
        odometerKm: 1200,
        fuelLevelPercent: 60,
        notes: 'Small scratch on the door',
        deductionMinor: 3000,
        deductionReason: 'Scratch repair',
      },
    });
    expect(returned.status).toBe(200);
    expect(returned.body.booking.status).toBe('completed');
    expect(returned.body.depositRefundedMinor).toBe(17000);
    expect(await ledgerBalances()).toEqual({
      platform_cash: 8000,
      booking_escrow: 0,
      deposit_held: 0,
      owner_payable: -7000,
      platform_revenue: -1000,
    });
    expect(await ledgerTotal()).toBe(0);

    // The owner sees what can be withdrawn, and cannot withdraw more than that.
    const balance = await api(app, { method: 'GET', url: '/payouts/balance', token: s.tokens.owner });
    expect(balance.body.balances).toEqual([{ currency: 'USD', availableMinor: 7000, pendingPayoutMinor: 0 }]);

    const tooMuch = await api(app, {
      method: 'POST',
      url: '/payouts',
      token: s.tokens.owner,
      body: { amountMinor: 8000, currency: 'USD', destination: 'Test account' },
    });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.availableMinor).toBe(7000);

    const requested = await api(app, {
      method: 'POST',
      url: '/payouts',
      token: s.tokens.owner,
      body: { amountMinor: 7000, currency: 'USD', destination: 'Test account' },
    });
    expect(requested.status).toBe(201);
    const payoutId = requested.body.payout.id as string;
    expect((await ledgerBalances()).payout_pending).toBe(-7000);
    expect((await ledgerBalances()).owner_payable).toBe(0);

    // Finance pays it. What is left in cash is exactly Via Nostra's commission.
    const payoutPaid = await api(app, {
      method: 'POST',
      url: `/admin/payouts/${payoutId}/pay`,
      token: s.tokens.finance,
    });
    expect(payoutPaid.status).toBe(200);
    const final = await ledgerBalances();
    expect(final.platform_cash).toBe(1000);
    expect(final.platform_revenue).toBe(-1000);
    expect(final.payout_pending).toBe(0);
    expect(await ledgerTotal()).toBe(0);
  });

  it('does not allow two bookings of the same car on the same dates', async () => {
    const s = await scenario();
    const other = await createUser({ roles: ['renter'] });
    const otherToken = tokenFor(app, other.id);

    expect((await book(s.tokens.renter, s.car.id, 2)).status).toBe(201);
    expect((await book(otherToken, s.car.id, 2)).status).toBe(409);
    // A booking that starts the day the other ends is fine.
    expect((await book(otherToken, s.car.id, 3)).status).toBe(201);
  });

  it('gives a full refund when cancelling more than 48 hours ahead', async () => {
    const s = await scenario();
    const created = await book(s.tokens.renter, s.car.id, 3);
    const id = created.body.booking.id as string;
    await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.tokens.renter });

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${id}/cancel`,
      token: s.tokens.renter,
      body: { reason: 'My plans changed' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refundMinor).toBe(25000);
    expect(await ledgerBalances()).toEqual({ platform_cash: 0, booking_escrow: 0, deposit_held: 0 });
  });

  it('gives the deposit and half the rental back when cancelling close to the start', async () => {
    const s = await scenario();
    const created = await book(s.tokens.renter, s.car.id, 1);
    const id = created.body.booking.id as string;
    await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.tokens.renter });

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${id}/cancel`,
      token: s.tokens.renter,
      body: { reason: 'Cannot make it any more' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refundMinor).toBe(22500);
    expect(await ledgerBalances()).toEqual({
      platform_cash: 2500,
      booking_escrow: 0,
      deposit_held: 0,
      owner_payable: -2000,
      platform_revenue: -500,
    });
    expect(await ledgerTotal()).toBe(0);
  });

  it('refunds the renter in full when the owner cancels', async () => {
    const s = await scenario();
    const created = await book(s.tokens.renter, s.car.id, 1);
    const id = created.body.booking.id as string;
    await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.tokens.renter });

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${id}/cancel`,
      token: s.tokens.owner,
      body: { reason: 'The car needs repairs' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refundMinor).toBe(25000);
    expect(await ledgerTotal()).toBe(0);
  });

  it('cancels an unpaid booking without moving any money', async () => {
    const s = await scenario();
    const created = await book(s.tokens.renter, s.car.id, 2);
    const id = created.body.booking.id as string;

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${id}/cancel`,
      token: s.tokens.renter,
      body: { reason: 'Changed my mind' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refundMinor).toBe(0);
    expect(await ledgerTransactionCount()).toBe(0);
  });

  it('frees the dates when an unpaid booking runs out of time', async () => {
    const s = await scenario();
    const other = await createUser({ roles: ['renter'] });
    const otherToken = tokenFor(app, other.id);

    const first = await book(s.tokens.renter, s.car.id, 5);
    expect(first.status).toBe(201);
    const firstId = first.body.booking.id as string;
    expect((await book(otherToken, s.car.id, 5)).status).toBe(409);

    await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [firstId]);
    expect(await expireStaleBookings()).toBe(1);

    expect((await book(otherToken, s.car.id, 5)).status).toBe(201);
    const latePayment = await api(app, {
      method: 'POST',
      url: `/bookings/${firstId}/pay`,
      token: s.tokens.renter,
    });
    expect(latePayment.status).toBe(409);
    expect(await ledgerTransactionCount()).toBe(0);
  });
});

// File: backend/tests/integration/money-flow.test.ts
// END OF FILE