// Project: Via Nostra
// File: backend/tests/integration/payments-export.test.ts
// Purpose: Tests the accountant's "payments and refunds" CSV through the real API and a
//          real test database: every payment and refund is listed with its M-Pesa code
//          and a state (received, sent, or still to send), finance staff only, and no
//          names, emails or phone numbers appear.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import {
  api,
  createHub,
  createLiveCar,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('payments and refunds export', () => {
  let app: FastifyInstance;
  let sequence = 0;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function download(token: string | undefined, query: string) {
    sequence += 1;
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/exports/payments?${query}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      remoteAddress: `10.4.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
    return { status: response.statusCode, text: response.body };
  }

  it('lists payments and refunds with their M-Pesa codes and states', async () => {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    const renterToken = tokenFor(app, renter.id);

    const startDate = addDaysIso(todayIso(), 3);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: renterToken,
      body: { carId: car.id, startDate, endDate: addDaysIso(startDate, 1) },
    });
    const bookingId = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: renterToken })).status).toBe(200);

    // The M-Pesa code of the payment, and two refunds: one sent, one still to send.
    await pool.query(
      `INSERT INTO payment_attempts
         (booking_id, provider, provider_reference, amount_minor, currency, status, provider_receipt, phone, completed_at)
       VALUES ($1, 'mpesa', 'ws_CO_exporttest', 25000, 'USD', 'succeeded', 'QGH7EXPORT1', '0712345678', now())`,
      [bookingId],
    );
    await pool.query(
      `INSERT INTO payments (booking_id, kind, provider, provider_reference, amount_minor, currency)
       VALUES ($1, 'refund', 'mpesa', 'QGH7SENT0001', 10000, 'USD'),
              ($1, 'refund', 'mpesa', 'manual-abc-123', 5000, 'USD')`,
      [bookingId],
    );

    const financeToken = tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id);
    const today = todayIso();
    const file = await download(financeToken, `from=${today}&to=${today}`);
    expect(file.status).toBe(200);

    const lines = file.text.trim().split('\r\n');
    expect(lines[0]).toBe('created_at,booking_id,kind,provider,code,state,amount_minor,currency');
    expect(lines).toHaveLength(4);
    const body = lines.slice(1).join('\n');
    expect(body).toContain('QGH7EXPORT1');
    expect(body).toMatch(/refund,mpesa,QGH7SENT0001,sent,10000/);
    expect(body).toMatch(/refund,mpesa,,to send,5000/);
    expect(body).not.toContain('manual-');
    expect(body).not.toContain('@');
    expect(body).not.toContain('0712345678');
  });

  it('is for finance staff only', async () => {
    await resetData();
    const today = todayIso();
    const support = tokenFor(app, (await createUser({ roles: ['support_agent'] })).id);
    expect((await download(support, `from=${today}&to=${today}`)).status).toBe(403);
    expect((await download(undefined, `from=${today}&to=${today}`)).status).toBe(401);
  });
});

// File: backend/tests/integration/payments-export.test.ts
// END OF FILE