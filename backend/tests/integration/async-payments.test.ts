// Project: Via Nostra
// File: backend/tests/integration/async-payments.test.ts
// Purpose: Tests payments that the provider confirms later, through the real API and a
//          real test database: a payment starts, waits and is confirmed by a signed
//          message; messages repeated, unsigned, altered or old change nothing; a failed
//          payment can be retried; a wrong amount is flagged for review; and a payment
//          that arrives too late (expired, taken by someone else, or paid twice) is
//          refunded in full. The ledger must hold the right amounts after every case.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { signPayload } from '../../src/payments/signature.js';
import {
  api,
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

// This file uses the provider that confirms payments later. It must be set before the
// application is loaded.
vi.hoisted(() => {
  process.env.PAYMENT_PROVIDER = 'test_async';
});

const SECRET = process.env.PAYMENT_WEBHOOK_SECRET ?? '';
const AFTER_PAYMENT = { platform_cash: 25000, booking_escrow: -5000, deposit_held: -20000 };

describe.skipIf(!testDatabaseConfigured)('payments confirmed later', () => {
  let app: FastifyInstance;
  let sequence = 0;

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
    const finance = await createUser({ roles: ['finance_admin'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    return {
      renter,
      owner,
      finance,
      car,
      renterToken: tokenFor(app, renter.id),
      ownerToken: tokenFor(app, owner.id),
    };
  }

  type Scenario = Awaited<ReturnType<typeof scenario>>;

  async function book(token: string, carId: string, startOffset = 3): Promise<string> {
    const startDate = addDaysIso(todayIso(), startOffset);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token,
      body: { carId, startDate, endDate: addDaysIso(startDate, 1) },
    });
    expect(created.status).toBe(201);
    return created.body.booking.id as string;
  }

  async function pay(token: string, bookingId: string) {
    return api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token });
  }

  async function startedPayment(s: Scenario, startOffset = 3) {
    const bookingId = await book(s.renterToken, s.car.id, startOffset);
    const paid = await pay(s.renterToken, bookingId);
    expect(paid.status).toBe(200);
    expect(paid.body.payment.status).toBe('pending');
    return { bookingId, reference: paid.body.payment.reference as string };
  }

  async function webhook(
    event: Record<string, unknown>,
    options: { secret?: string; timestamp?: number; sendInstead?: string; provider?: string } = {},
  ) {
    const raw = JSON.stringify(event);
    sequence += 1;
    const response = await app.inject({
      method: 'POST',
      url: `/api/v1/webhooks/payments/${options.provider ?? 'test_async'}`,
      headers: {
        'content-type': 'application/json',
        'x-vianostra-signature': signPayload(options.secret ?? SECRET, raw, options.timestamp),
      },
      payload: options.sendInstead ?? raw,
      remoteAddress: `10.9.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
    return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
  }

  const succeeded = (reference: string, amountMinor = 25000) => ({
    event: 'payment.succeeded',
    reference,
    amountMinor,
    currency: 'USD',
  });

  async function bookingStatus(id: string): Promise<string> {
    const result = await pool.query<{ status: string }>(`SELECT status::text AS status FROM bookings WHERE id = $1`, [id]);
    return result.rows[0]?.status ?? '';
  }

  async function attemptStatus(reference: string): Promise<string> {
    const result = await pool.query<{ status: string }>(
      `SELECT status::text AS status FROM payment_attempts WHERE provider_reference = $1`,
      [reference],
    );
    return result.rows[0]?.status ?? '';
  }

  async function notes(userId: string, title: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('waits for the provider, then confirms the booking with the right money', async () => {
    const s = await scenario();
    const p = await startedPayment(s);

    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');
    expect(await ledgerTransactionCount()).toBe(0);
    const view = await api(app, { method: 'GET', url: `/bookings/${p.bookingId}`, token: s.renterToken });
    expect(view.body.paymentAttempt.status).toBe('pending');
    expect(view.body.paymentAttempt.reference).toBe(p.reference);

    // Clicking Pay again reuses the payment already under way.
    const again = await pay(s.renterToken, p.bookingId);
    expect(again.body.payment.reference).toBe(p.reference);

    const confirmed = await webhook(succeeded(p.reference));
    expect(confirmed.status).toBe(200);
    expect(await bookingStatus(p.bookingId)).toBe('confirmed');
    expect(await attemptStatus(p.reference)).toBe('succeeded');
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
    expect(await ledgerTotal()).toBe(0);
    expect(await notes(s.renter.id, 'Payment confirmed')).toBe(1);
    expect(await notes(s.owner.id, 'New booking for your car')).toBe(1);
  });

  it('does nothing when the same message arrives again', async () => {
    const s = await scenario();
    const p = await startedPayment(s);
    expect((await webhook(succeeded(p.reference))).status).toBe(200);
    const transactions = await ledgerTransactionCount();

    expect((await webhook(succeeded(p.reference))).status).toBe(200);
    expect(await ledgerTransactionCount()).toBe(transactions);
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
    expect(await notes(s.owner.id, 'New booking for your car')).toBe(1);
  });

  it('refuses unsigned, wrongly signed, altered and old messages, and changes nothing', async () => {
    const s = await scenario();
    const p = await startedPayment(s);

    const wrongSecret = await webhook(succeeded(p.reference), { secret: 'another-secret-another-secret-12345' });
    expect(wrongSecret.status).toBe(400);

    const altered = await webhook(succeeded(p.reference, 25000), {
      sendInstead: JSON.stringify(succeeded(p.reference, 1)),
    });
    expect(altered.status).toBe(400);

    const old = await webhook(succeeded(p.reference), { timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect(old.status).toBe(400);

    const unsigned = await app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/test_async',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(succeeded(p.reference)),
      remoteAddress: '10.8.0.1',
    });
    expect(unsigned.statusCode).toBe(400);

    expect(await attemptStatus(p.reference)).toBe('pending');
    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');
    expect(await ledgerTransactionCount()).toBe(0);
  });

  it('says it knows nothing about other providers, and accepts a message about an unknown payment quietly', async () => {
    const s = await scenario();
    await startedPayment(s);
    expect((await webhook(succeeded('testasync_reference_123'), { provider: 'test' })).status).toBe(404);
    expect((await webhook(succeeded('testasync_never_seen_before'))).status).toBe(200);
    expect(await ledgerTransactionCount()).toBe(0);
  });

  it('tells the renter why a payment failed, and lets them try again', async () => {
    const s = await scenario();
    const p = await startedPayment(s);

    const failed = await webhook({
      event: 'payment.failed',
      reference: p.reference,
      amountMinor: 25000,
      currency: 'USD',
      reason: 'Insufficient funds',
    });
    expect(failed.status).toBe(200);
    expect(await attemptStatus(p.reference)).toBe('failed');
    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');
    expect(await ledgerTransactionCount()).toBe(0);
    expect(await notes(s.renter.id, 'Your payment did not go through')).toBe(1);

    const view = await api(app, { method: 'GET', url: `/bookings/${p.bookingId}`, token: s.renterToken });
    expect(view.body.paymentAttempt.status).toBe('failed');
    expect(view.body.paymentAttempt.failureReason).toBe('Insufficient funds');

    const retry = await pay(s.renterToken, p.bookingId);
    expect(retry.status).toBe(200);
    expect(retry.body.payment.reference).not.toBe(p.reference);
    expect((await webhook(succeeded(retry.body.payment.reference as string))).status).toBe(200);
    expect(await bookingStatus(p.bookingId)).toBe('confirmed');
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
  });

  it('does not confirm a payment of the wrong amount, and tells finance staff', async () => {
    const s = await scenario();
    const p = await startedPayment(s);

    expect((await webhook(succeeded(p.reference, 1000))).status).toBe(200);
    expect(await attemptStatus(p.reference)).toBe('needs_review');
    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');
    expect(await ledgerTransactionCount()).toBe(0);
    expect(await notes(s.finance.id, 'A payment needs review')).toBe(1);

    // The renter is not offered a second payment on top of one that is being checked.
    const view = await api(app, { method: 'GET', url: `/bookings/${p.bookingId}`, token: s.renterToken });
    expect(view.body.paymentAttempt.status).toBe('needs_review');
  });

  it('refunds a payment that arrives after the booking expired', async () => {
    const s = await scenario();
    const p = await startedPayment(s);
    await pool.query(`UPDATE bookings SET status = 'expired', expires_at = now() - interval '1 minute' WHERE id = $1`, [
      p.bookingId,
    ]);

    expect((await webhook(succeeded(p.reference))).status).toBe(200);
    expect(await attemptStatus(p.reference)).toBe('refunded_late');
    expect(await bookingStatus(p.bookingId)).toBe('expired');
    expect(await ledgerBalances()).toEqual({ platform_cash: 0, booking_escrow: 0, deposit_held: 0 });
    expect(await ledgerTotal()).toBe(0);
    expect(await notes(s.renter.id, 'Your payment was refunded')).toBe(1);

    const rows = await pool.query<{ kind: string }>(
      `SELECT kind::text AS kind FROM payments WHERE booking_id = $1 ORDER BY created_at`,
      [p.bookingId],
    );
    expect(rows.rows.map((row) => row.kind)).toEqual(['charge', 'refund']);
  });

  it('refunds a payment that arrives after someone else took the dates', async () => {
    const s = await scenario();
    const other = await createUser({ roles: ['renter'] });
    const otherToken = tokenFor(app, other.id);

    const a = await startedPayment(s, 4);
    // The first renter's hold ran out while they were still paying.
    await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [a.bookingId]);

    const bId = await book(otherToken, s.car.id, 4);
    const bPaid = await pay(otherToken, bId);
    expect((await webhook(succeeded(bPaid.body.payment.reference as string))).status).toBe(200);
    expect(await bookingStatus(bId)).toBe('confirmed');

    expect((await webhook(succeeded(a.reference))).status).toBe(200);
    expect(await attemptStatus(a.reference)).toBe('refunded_late');
    expect(await bookingStatus(a.bookingId)).toBe('expired');
    expect(await bookingStatus(bId)).toBe('confirmed');
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
    expect(await ledgerTotal()).toBe(0);
  });

  it('refunds a second payment of a booking that is already paid', async () => {
    const s = await scenario();
    const p = await startedPayment(s);
    expect((await webhook(succeeded(p.reference))).status).toBe(200);

    await pool.query(
      `INSERT INTO payment_attempts (booking_id, provider, provider_reference, amount_minor, currency)
       VALUES ($1, 'test_async', 'testasync_duplicate_payment_1', 25000, 'USD')`,
      [p.bookingId],
    );
    expect((await webhook(succeeded('testasync_duplicate_payment_1'))).status).toBe(200);

    expect(await attemptStatus('testasync_duplicate_payment_1')).toBe('refunded_late');
    expect(await bookingStatus(p.bookingId)).toBe('confirmed');
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
    expect(await ledgerTotal()).toBe(0);
  });

  it('lets the renter play the provider in development, and nobody else', async () => {
    const s = await scenario();
    const p = await startedPayment(s);
    const stranger = await createUser({ roles: ['renter'] });

    const refused = await api(app, {
      method: 'POST',
      url: `/dev/payments/${p.reference}/succeed`,
      token: tokenFor(app, stranger.id),
    });
    expect(refused.status).toBe(404);
    expect((await api(app, { method: 'POST', url: `/dev/payments/${p.reference}/succeed` })).status).toBe(401);

    const played = await api(app, {
      method: 'POST',
      url: `/dev/payments/${p.reference}/succeed`,
      token: s.renterToken,
    });
    expect(played.status).toBe(200);
    expect(played.body.result).toBe('confirmed');
    expect(await bookingStatus(p.bookingId)).toBe('confirmed');
  });
});

// File: backend/tests/integration/async-payments.test.ts
// END OF FILE