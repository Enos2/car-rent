// Project: Via Nostra
// File: backend/tests/integration/extensions-mpesa.test.ts
// Purpose: Tests extending a rental with M-Pesa through the real API and a real test
//          database, with Safaricom pretended by a stand-in: a payment is started and the
//          rental is extended when Safaricom confirms it; a repeated or wrong-secret
//          message changes nothing; a cancelled prompt leaves the rental alone and lets the
//          renter try again; a wrong amount is flagged for review; and if the dates were
//          taken while the renter paid, the money is refunded in full for finance staff to
//          send, the rental stays as it was, and the books balance.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

describe.skipIf(!testDatabaseConfigured)('extending a rental with M-Pesa', () => {
  let app: FastifyInstance;
  let sequence = 0;
  let checkoutCounter = 0;
  const stkRequests: Array<Record<string, unknown>> = [];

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
        CheckoutRequestID: `ws_CO_ext_${Date.now()}_${checkoutCounter}`,
        ResponseCode: '0',
        ResponseDescription: 'Success',
        CustomerMessage: 'Success',
      });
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

  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  function callback(reference: string, options: { code?: number; amount?: number; receipt?: string; secret?: string } = {}) {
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
                    { Name: 'Amount', Value: options.amount ?? 0 },
                    { Name: 'MpesaReceiptNumber', Value: options.receipt ?? 'QGH7EXTEND1' },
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
      url: `/api/v1/webhooks/mpesa/${options.secret ?? SECRET}`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(body),
      remoteAddress: `10.6.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
  }

  // A 2-day rental in shillings, paid with M-Pesa (KES 300), handed over and confirmed.
  async function rental() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const car = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET currency = 'KES' WHERE id = $1`, [car.id]);
    const tokens = {
      renter: tokenFor(app, renter.id),
      manager: tokenFor(app, manager.id),
      other: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: day(0), endDate: day(2) },
    });
    const id = created.body.booking.id as string;
    const paid = await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: tokens.renter, body: { phone: '0712345678' } });
    expect(paid.status).toBe(200);
    expect((await callback(paid.body.payment.reference, { amount: 300, receipt: 'QGH7PAYFIRST' })).statusCode).toBe(200);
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
    return { id, car, tokens };
  }
  type Rental = Awaited<ReturnType<typeof rental>>;

  const start = (s: Rental, end: number, phone: string | undefined = '0712 345 678') =>
    api(app, {
      method: 'POST',
      url: `/bookings/${s.id}/extend`,
      token: s.tokens.renter,
      body: { newEndDate: day(end), ...(phone ? { phone } : {}) },
    });

  async function state(id: string) {
    const booking = await pool.query<{ endDate: string; days: number }>(
      `SELECT to_char(end_date, 'YYYY-MM-DD') AS "endDate", days::int AS days FROM bookings WHERE id = $1`,
      [id],
    );
    const extensions = await pool.query<{ status: string }>(`SELECT status::text AS status FROM booking_extensions WHERE booking_id = $1 ORDER BY created_at`, [id]);
    return { booking: booking.rows[0], extensions: extensions.rows.map((item) => item.status) };
  }

  async function attemptStatus(reference: string): Promise<string | undefined> {
    const result = await pool.query<{ status: string }>(`SELECT status::text AS status FROM payment_attempts WHERE provider_reference = $1`, [reference]);
    return result.rows[0]?.status;
  }

  it('starts a payment, and extends the rental when Safaricom confirms it', async () => {
    const s = await rental();
    const begun = await start(s, 5);
    expect(begun.status).toBe(200);
    expect(begun.body).toMatchObject({ status: 'pending', extension: { extraDays: 3, amountMinor: 15_000, currency: 'KES' } });
    expect(begun.body.payment.instructions).toContain('M-Pesa PIN');
    const request = stkRequests.at(-1) ?? {};
    expect(request).toMatchObject({ PartyA: '254712345678', Amount: 150 });

    // Nothing has changed yet, and a repeated click reuses the same payment.
    expect(await state(s.id)).toMatchObject({ booking: { endDate: day(2), days: 2 }, extensions: ['pending_payment'] });
    const again = await start(s, 5);
    expect(again.body.payment.reference).toBe(begun.body.payment.reference);

    const reference = begun.body.payment.reference as string;
    expect((await callback(reference, { amount: 150, secret: 'not-the-right-secret-at-all-1234' })).statusCode).toBe(404);
    expect((await state(s.id)).booking?.endDate).toBe(day(2));

    expect((await callback(reference, { amount: 150, receipt: 'QGH7EXTEND1' })).statusCode).toBe(200);
    expect(await state(s.id)).toMatchObject({ booking: { endDate: day(5), days: 5 }, extensions: ['paid'] });
    expect(await attemptStatus(reference)).toBe('succeeded');
    const balances = await ledgerBalances();
    expect(balances).toMatchObject({ platform_cash: 45_000, owner_payable: -20_000, platform_revenue: -5_000 });
    expect(await ledgerTotal()).toBe(0);

    // The same message again changes nothing.
    expect((await callback(reference, { amount: 150 })).statusCode).toBe(200);
    expect((await ledgerBalances()).platform_cash).toBe(45_000);
  });

  it('leaves the rental alone after a cancelled prompt, and lets the renter try again', async () => {
    const s = await rental();
    const begun = await start(s, 4);
    expect((await callback(begun.body.payment.reference, { code: 1032 })).statusCode).toBe(200);
    expect(await state(s.id)).toMatchObject({ booking: { endDate: day(2) }, extensions: ['cancelled'] });
    expect(await attemptStatus(begun.body.payment.reference)).toBe('failed');
    expect((await ledgerBalances()).platform_cash).toBe(30_000);

    const retry = await start(s, 4);
    expect(retry.status).toBe(200);
    expect(retry.body.payment.reference).not.toBe(begun.body.payment.reference);
  });

  it('flags a payment of the wrong amount for review and does not extend', async () => {
    const s = await rental();
    const begun = await start(s, 4);
    expect((await callback(begun.body.payment.reference, { amount: 50 })).statusCode).toBe(200);
    expect(await attemptStatus(begun.body.payment.reference)).toBe('needs_review');
    expect(await state(s.id)).toMatchObject({ booking: { endDate: day(2) }, extensions: ['pending_payment'] });
    expect(await ledgerTotal()).toBe(0);
  });

  it('refunds in full when the dates were taken while the renter paid', async () => {
    const s = await rental();
    const begun = await start(s, 5);
    const reference = begun.body.payment.reference as string;

    // Someone else books the extra days while the prompt is open.
    const other = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.other,
      body: { carId: s.car.id, startDate: day(3), endDate: day(4) },
    });
    expect(other.status).toBe(201);

    expect((await callback(reference, { amount: 150, receipt: 'QGH7TOOLATE1' })).statusCode).toBe(200);
    expect(await state(s.id)).toMatchObject({ booking: { endDate: day(2), days: 2 }, extensions: ['cancelled'] });
    expect(await attemptStatus(reference)).toBe('refunded_late');

    const refunds = await pool.query<{ provider_reference: string }>(
      `SELECT provider_reference FROM payments WHERE booking_id = $1 AND kind = 'refund'`,
      [s.id],
    );
    expect(refunds.rows).toHaveLength(1);
    expect(refunds.rows[0]?.provider_reference).toMatch(/^manual-/);
    const balances = await ledgerBalances();
    expect(balances.platform_cash).toBe(30_000);
    expect(balances.owner_payable).toBe(-8_000);
    expect(await ledgerTotal()).toBe(0);
    const told = await pool.query(`SELECT 1 FROM notifications WHERE title = 'Your extension payment was refunded'`);
    expect(told.rowCount).toBe(1);
  });

  it('needs a valid phone number', async () => {
    const s = await rental();
    expect((await start(s, 4, undefined)).status).toBe(400);
    expect((await start(s, 4, '12345')).status).toBe(400);
    expect((await state(s.id)).extensions).toEqual([]);
  });
});

// File: backend/tests/integration/extensions-mpesa.test.ts
// END OF FILE