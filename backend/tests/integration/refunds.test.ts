// Project: Via Nostra
// File: backend/tests/integration/refunds.test.ts
// Purpose: Tests the finance list of M-Pesa refunds to send, through the real API and a
//          real test database: finance staff see the renter's name, phone and amount;
//          other staff and visitors do not; a refund is marked as sent with the M-Pesa
//          code (which replaces the "manual" reference); the renter is told with the
//          code; the audit log records it; and it cannot be marked twice.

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

describe.skipIf(!testDatabaseConfigured)('M-Pesa refunds to send', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // A paid booking with an M-Pesa refund waiting to be sent (set up directly in the database).
  async function scenario() {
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
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: renterToken })).status).toBe(200);

    await pool.query(
      `INSERT INTO payment_attempts
         (booking_id, provider, provider_reference, amount_minor, currency, status, phone, completed_at)
       VALUES ($1, 'mpesa', 'ws_CO_refundtest', 25000, 'USD', 'succeeded', '0712 345 678', now())`,
      [bookingId],
    );
    await pool.query(
      `INSERT INTO payments (booking_id, kind, provider, provider_reference, amount_minor, currency)
       VALUES ($1, 'refund', 'mpesa', 'manual-test-0001', 20000, 'USD')`,
      [bookingId],
    );
    return {
      renter,
      bookingId,
      financeToken: tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id),
      supportToken: tokenFor(app, (await createUser({ roles: ['support_agent'] })).id),
    };
  }

  it('shows finance staff what to send, and nobody else', async () => {
    const s = await scenario();
    const list = await api(app, { method: 'GET', url: '/admin/refunds-due', token: s.financeToken });
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({
      bookingId: s.bookingId,
      phone: '0712 345 678',
      amountMinor: 20000,
      currency: 'USD',
      car: 'Test Car',
    });

    expect((await api(app, { method: 'GET', url: '/admin/refunds-due', token: s.supportToken })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/admin/refunds-due' })).status).toBe(401);
  });

  it('marks a refund as sent with the M-Pesa code, tells the renter and records it', async () => {
    const s = await scenario();
    const id = (await api(app, { method: 'GET', url: '/admin/refunds-due', token: s.financeToken })).body.items[0].id as string;

    expect(
      (await api(app, { method: 'POST', url: `/admin/refunds/${id}/sent`, token: s.supportToken, body: { mpesaCode: 'QGH7REFUND1' } })).status,
    ).toBe(403);
    expect(
      (await api(app, { method: 'POST', url: `/admin/refunds/${id}/sent`, token: s.financeToken, body: { mpesaCode: 'x' } })).status,
    ).toBe(400);

    const sent = await api(app, {
      method: 'POST',
      url: `/admin/refunds/${id}/sent`,
      token: s.financeToken,
      body: { mpesaCode: 'qgh7refund1' },
    });
    expect(sent.status).toBe(200);

    const row = await pool.query<{ provider_reference: string }>(`SELECT provider_reference FROM payments WHERE id = $1`, [id]);
    expect(row.rows[0]?.provider_reference).toBe('QGH7REFUND1');
    expect((await api(app, { method: 'GET', url: '/admin/refunds-due', token: s.financeToken })).body.total).toBe(0);

    const note = await pool.query<{ body: string }>(
      `SELECT body FROM notifications WHERE user_id = $1 AND title = 'Your refund was sent'`,
      [s.renter.id],
    );
    expect(note.rows).toHaveLength(1);
    expect(note.rows[0]?.body).toContain('QGH7REFUND1');

    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'refund.sent' AND entity_id = $1`, [id]);
    expect(audit.rowCount).toBe(1);

    const again = await api(app, {
      method: 'POST',
      url: `/admin/refunds/${id}/sent`,
      token: s.financeToken,
      body: { mpesaCode: 'QGH7REFUND2' },
    });
    expect(again.status).toBe(404);
  });
});

// File: backend/tests/integration/refunds.test.ts
// END OF FILE