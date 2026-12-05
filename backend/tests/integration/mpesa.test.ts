// Project: Via Nostra
// File: backend/tests/integration/mpesa.test.ts
// Purpose: Tests M-Pesa payments through the real API and a real test database, with
//          Safaricom pretended by a stand-in: the phone is needed, a prompt is sent, a
//          callback with the right secret confirms the booking and records the M-Pesa
//          code, a wrong secret or the generic webhook address changes nothing, a wrong
//          amount is flagged for review, a cancelled prompt lets the renter retry, a
//          lost callback is settled by asking Safaricom, a car priced with cents or in
//          dollars cannot be paid, and refunds are recorded for finance staff to send.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { reconcilePendingPayments } from '../../src/payments/reconcile.js';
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

// These must be set before the application is loaded.
vi.hoisted(() => {
  process.env.PAYMENT_PROVIDER = 'mpesa';
  process.env.MPESA_ENV = 'sandbox';
  process.env.MPESA_CONSUMER_KEY = 'test-key';
  process.env.MPESA_CONSUMER_SECRET = 'test-secret';
  process.env.MPESA_SHORTCODE = '174379';
  process.env.MPESA_PASSKEY = 'test-passkey';
  process.env.MPESA_CALLBACK_BASE_URL = 'https://example.test';
  process.env.MPESA_CALLBACK_SECRET = 'callback-secret-for-tests-123456';
});

const SECRET = 'callback-secret-for-tests-123456';
const AFTER_PAYMENT = { platform_cash: 25000, booking_escrow: -5000, deposit_held: -20000 };

describe.skipIf(!testDatabaseConfigured)('M-Pesa payments', () => {
  let app: FastifyInstance;
  let sequence = 0;
  let checkoutCounter = 0;
  const stkRequests: Array<Record<string, unknown>> = [];
  let queryResult: Record<string, unknown> = {
    errorCode: '500.001.1001',
    errorMessage: 'The transaction is being processed',
  };

  // Pretends to be Safaricom, so nothing leaves the computer.
  const fakeSafaricom = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const reply = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.includes('/oauth/v1/generate')) {
      return reply({ access_token: 'token', expires_in: '3599' });
    }
    if (url.includes('/mpesa/stkpush/v1/processrequest')) {
      stkRequests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      checkoutCounter += 1;
      return reply({
        MerchantRequestID: `m${checkoutCounter}`,
        CheckoutRequestID: `ws_CO_test_${Date.now()}_${checkoutCounter}`,
        ResponseCode: '0',
        ResponseDescription: 'Success',
        CustomerMessage: 'Success',
      });
    }
    if (url.includes('/mpesa/stkpushquery/v1/query')) {
      return reply(queryResult);
    }
    return reply({ errorMessage: 'unexpected request' }, 404);
  });

  beforeAll(async () => {
    vi.stubGlobal('fetch', fakeSafaricom);
    app = await startTestApp();
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await stopTestApp(app);
  });

  async function scenario() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET currency = 'KES' WHERE id = $1`, [car.id]);
    return { renter, owner, car, renterToken: tokenFor(app, renter.id), ownerToken: tokenFor(app, owner.id) };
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

  const pay = (token: string, bookingId: string, phone?: string) =>
    api(app, {
      method: 'POST',
      url: `/bookings/${bookingId}/pay`,
      token,
      ...(phone ? { body: { phone } } : {}),
    });

  async function started(s: Scenario, startOffset = 3) {
    const bookingId = await book(s.renterToken, s.car.id, startOffset);
    const paid = await pay(s.renterToken, bookingId, '0712 345 678');
    expect(paid.status).toBe(200);
    expect(paid.body.payment.status).toBe('pending');
    return { bookingId, reference: paid.body.payment.reference as string };
  }

  function callback(
    reference: string,
    options: { code?: number; amount?: number; receipt?: string; secret?: string; path?: string } = {},
  ) {
    const code = options.code ?? 0;
    const body = {
      Body: {
        stkCallback: {
          MerchantRequestID: 'm',
          CheckoutRequestID: reference,
          ResultCode: code,
          ResultDesc: code === 0 ? 'The service request is processed successfully.' : 'Request cancelled by user',
          ...(code === 0
            ? {
                CallbackMetadata: {
                  Item: [
                    { Name: 'Amount', Value: options.amount ?? 250 },
                    { Name: 'MpesaReceiptNumber', Value: options.receipt ?? 'QGH7TEST01' },
                    { Name: 'TransactionDate', Value: 20261201120000 },
                    { Name: 'PhoneNumber', Value: 254712345678 },
                  ],
                },
              }
            : {}),
        },
      },
    };
    sequence += 1;
    return app.inject({
      method: 'POST',
      url: options.path ?? `/api/v1/webhooks/mpesa/${options.secret ?? SECRET}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(body),
      remoteAddress: `10.6.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
  }

  async function bookingStatus(id: string): Promise<string> {
    const result = await pool.query<{ status: string }>(`SELECT status::text AS status FROM bookings WHERE id = $1`, [id]);
    return result.rows[0]?.status ?? '';
  }

  async function attempt(reference: string) {
    const result = await pool.query<{ status: string; provider_receipt: string | null; phone: string | null }>(
      `SELECT status::text AS status, provider_receipt, phone FROM payment_attempts WHERE provider_reference = $1`,
      [reference],
    );
    return result.rows[0];
  }

  it('needs a phone number, sends a prompt, and confirms the booking on the callback', async () => {
    const s = await scenario();
    const bookingId = await book(s.renterToken, s.car.id);

    const noPhone = await pay(s.renterToken, bookingId);
    expect(noPhone.status).toBe(400);
    expect(noPhone.body.message).toContain('phone number');
    const badPhone = await pay(s.renterToken, bookingId, '12345');
    expect(badPhone.status).toBe(400);
    expect(await ledgerTransactionCount()).toBe(0);

    const paid = await pay(s.renterToken, bookingId, '0712 345 678');
    expect(paid.status).toBe(200);
    expect(paid.body.payment.instructions).toContain('M-Pesa PIN');
    const reference = paid.body.payment.reference as string;

    const request = stkRequests.at(-1) ?? {};
    expect(request.PartyA).toBe('254712345678');
    expect(request.PhoneNumber).toBe('254712345678');
    expect(request.Amount).toBe(250);
    expect(request.BusinessShortCode).toBe('174379');
    expect(String(request.CallBackURL)).toBe(`https://example.test/api/v1/webhooks/mpesa/${SECRET}`);

    expect(await bookingStatus(bookingId)).toBe('pending_payment');
    expect((await attempt(reference))?.phone).toBe('0712 345 678');

    const accepted = await callback(reference);
    expect(accepted.statusCode).toBe(200);
    expect(JSON.parse(accepted.body)).toEqual({ ResultCode: 0, ResultDesc: 'Accepted' });
    expect(await bookingStatus(bookingId)).toBe('confirmed');
    expect((await attempt(reference))?.provider_receipt).toBe('QGH7TEST01');
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
    expect(await ledgerTotal()).toBe(0);

    const receipt = await api(app, { method: 'GET', url: `/bookings/${bookingId}/receipt`, token: s.renterToken });
    expect(receipt.status).toBe(200);
    expect(receipt.body.receipt.payment).toEqual({ method: 'M-Pesa', code: 'QGH7TEST01' });
    expect(receipt.body.receipt.totalMinor).toBe(25000);
    expect(receipt.body.receipt.currency).toBe('KES');
  });

  it('ignores a callback with the wrong secret, and the generic webhook address', async () => {
    const s = await scenario();
    const p = await started(s);

    expect((await callback(p.reference, { secret: 'not-the-right-secret-at-all-1234' })).statusCode).toBe(404);
    expect((await callback(p.reference, { path: '/api/v1/webhooks/payments/mpesa' })).statusCode).toBe(404);
    expect((await callback(p.reference, { path: '/api/v1/webhooks/mpesa/' })).statusCode).toBe(404);

    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');
    expect((await attempt(p.reference))?.status).toBe('pending');
    expect(await ledgerTransactionCount()).toBe(0);
  });

  it('does nothing when the same callback arrives twice', async () => {
    const s = await scenario();
    const p = await started(s);
    expect((await callback(p.reference)).statusCode).toBe(200);
    const transactions = await ledgerTransactionCount();
    expect((await callback(p.reference)).statusCode).toBe(200);
    expect(await ledgerTransactionCount()).toBe(transactions);
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
  });

  it('flags a payment of the wrong amount instead of confirming the booking', async () => {
    const s = await scenario();
    const p = await started(s);
    expect((await callback(p.reference, { amount: 100 })).statusCode).toBe(200);
    expect((await attempt(p.reference))?.status).toBe('needs_review');
    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');
    expect(await ledgerTransactionCount()).toBe(0);
  });

  it('lets the renter try again after a cancelled prompt', async () => {
    const s = await scenario();
    const p = await started(s);
    expect((await callback(p.reference, { code: 1032 })).statusCode).toBe(200);
    expect((await attempt(p.reference))?.status).toBe('failed');
    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');

    const view = await api(app, { method: 'GET', url: `/bookings/${p.bookingId}`, token: s.renterToken });
    expect(view.body.paymentAttempt.failureReason).toBe('The payment was cancelled on the phone');
    expect(view.body.payment.provider).toBe('mpesa');

    const retry = await pay(s.renterToken, p.bookingId, '0712345678');
    expect(retry.status).toBe(200);
    expect(retry.body.payment.reference).not.toBe(p.reference);
  });

  it('settles a payment whose callback never arrived, by asking Safaricom', async () => {
    const s = await scenario();
    const p = await started(s);

    // Too new: not asked about yet.
    expect(await reconcilePendingPayments()).toBe(0);

    await pool.query(`UPDATE payment_attempts SET created_at = now() - interval '5 minutes' WHERE provider_reference = $1`, [
      p.reference,
    ]);
    // Safaricom says it is still being processed: nothing changes.
    expect(await reconcilePendingPayments()).toBe(0);
    expect(await bookingStatus(p.bookingId)).toBe('pending_payment');

    queryResult = { ResultCode: '0', ResultDesc: 'The service request is processed successfully.' };
    expect(await reconcilePendingPayments()).toBe(1);
    expect(await bookingStatus(p.bookingId)).toBe('confirmed');
    expect(await ledgerBalances()).toEqual(AFTER_PAYMENT);
    queryResult = { errorCode: '500.001.1001', errorMessage: 'The transaction is being processed' };
  });

  it('cannot take a car priced with cents, or in dollars', async () => {
    const s = await scenario();
    await pool.query(`UPDATE cars SET daily_price_minor = 5050 WHERE id = $1`, [s.car.id]);
    const cents = await pay(s.renterToken, await book(s.renterToken, s.car.id), '0712345678');
    expect(cents.status).toBe(400);
    expect(cents.body.message).toContain('whole shillings');

    const other = await scenario();
    await pool.query(`UPDATE cars SET currency = 'USD' WHERE id = $1`, [other.car.id]);
    const dollars = await pay(other.renterToken, await book(other.renterToken, other.car.id), '0712345678');
    expect(dollars.status).toBe(400);
    expect(dollars.body.message).toContain('Kenyan shillings');
  });

  it('records a refund for finance staff to send by hand, and keeps the books balanced', async () => {
    const s = await scenario();
    const p = await started(s);
    await callback(p.reference);

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${p.bookingId}/cancel`,
      token: s.ownerToken,
      body: { reason: 'The car needs repairs' },
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.refundMinor).toBe(25000);

    const refunds = await pool.query<{ provider: string; provider_reference: string }>(
      `SELECT provider, provider_reference FROM payments WHERE booking_id = $1 AND kind = 'refund'`,
      [p.bookingId],
    );
    expect(refunds.rows).toHaveLength(1);
    expect(refunds.rows[0]?.provider).toBe('mpesa');
    expect(refunds.rows[0]?.provider_reference).toMatch(/^manual-/);
    expect(await ledgerTotal()).toBe(0);
  });
});

// File: backend/tests/integration/mpesa.test.ts
// END OF FILE