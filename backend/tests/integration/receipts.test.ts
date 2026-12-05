// Project: Via Nostra
// File: backend/tests/integration/receipts.test.ts
// Purpose: Tests receipts through the real API and a real test database: a renter gets a
//          payment receipt once the booking is paid, with a number that never changes;
//          an owner gets an earnings statement only after the renter confirms receiving
//          the car; nobody can open someone else's; and both can be downloaded as PDF.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import {
  api,
  assignStaff,
  createHub,
  createLiveCar,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('receipts', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // A rental that starts today, so the hub can hand the car over straight away.
  async function scenario() {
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
      stranger: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
    });
    expect(created.status).toBe(201);
    return { tokens, bookingId: created.body.booking.id as string };
  }

  async function pdf(token: string, path: string) {
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1${path}`,
      headers: { authorization: `Bearer ${token}` },
      remoteAddress: `10.5.0.${Math.floor(Math.random() * 250) + 1}`,
    });
    return {
      status: response.statusCode,
      type: String(response.headers['content-type']),
      disposition: String(response.headers['content-disposition']),
      start: response.rawPayload.subarray(0, 4).toString(),
    };
  }

  it('gives the renter a receipt once paid, with a number that never changes', async () => {
    const s = await scenario();
    const before = await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/receipt`, token: s.tokens.renter });
    expect(before.status).toBe(409);

    expect((await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/pay`, token: s.tokens.renter })).status).toBe(200);

    const first = await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/receipt`, token: s.tokens.renter });
    expect(first.status).toBe(200);
    const receipt = first.body.receipt;
    expect(receipt.number).toMatch(/^VN-\d{6}$/);
    expect(receipt.totalMinor).toBe(25000);
    expect(receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([5000, 20000]);
    expect(receipt.payment.method).toBe('Test payment (no real money)');

    const again = await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/receipt`, token: s.tokens.renter });
    expect(again.body.receipt.number).toBe(receipt.number);
  });

  it('lets only the renter open the payment receipt', async () => {
    const s = await scenario();
    await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/pay`, token: s.tokens.renter });
    for (const token of [s.tokens.stranger, s.tokens.owner]) {
      expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/receipt`, token })).status).toBe(404);
    }
    expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/receipt` })).status).toBe(401);
  });

  it('gives the owner an earnings statement only after the renter confirms receiving the car', async () => {
    const s = await scenario();
    await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/pay`, token: s.tokens.renter });

    const early = await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/owner-statement`, token: s.tokens.owner });
    expect(early.status).toBe(409);

    const handedOver = await api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.bookingId}/handover`,
      token: s.tokens.manager,
      body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
    });
    expect(handedOver.status).toBe(200);
    expect(
      (await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/confirm-receipt`, token: s.tokens.renter })).status,
    ).toBe(200);

    const statement = await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/owner-statement`, token: s.tokens.owner });
    expect(statement.status).toBe(200);
    expect(statement.body.receipt.totalMinor).toBe(4000);
    expect(statement.body.receipt.lines.map((line: { amountMinor: number }) => line.amountMinor)).toEqual([5000, -1000]);

    expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/owner-statement`, token: s.tokens.renter })).status).toBe(404);
    expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/owner-statement`, token: s.tokens.stranger })).status).toBe(404);
  });

  it('downloads both documents as PDF files', async () => {
    const s = await scenario();
    await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/pay`, token: s.tokens.renter });
    await api(app, {
      method: 'POST',
      url: `/admin/bookings/${s.bookingId}/handover`,
      token: s.tokens.manager,
      body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
    });
    await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/confirm-receipt`, token: s.tokens.renter });

    const receipt = await pdf(s.tokens.renter, `/bookings/${s.bookingId}/receipt.pdf`);
    expect(receipt.status).toBe(200);
    expect(receipt.type).toBe('application/pdf');
    expect(receipt.disposition).toContain('attachment');
    expect(receipt.start).toBe('%PDF');

    const statement = await pdf(s.tokens.owner, `/bookings/${s.bookingId}/owner-statement.pdf`);
    expect(statement.status).toBe(200);
    expect(statement.start).toBe('%PDF');

    expect((await pdf(s.tokens.stranger, `/bookings/${s.bookingId}/receipt.pdf`)).status).toBe(404);
  });
});

// File: backend/tests/integration/receipts.test.ts
// END OF FILE