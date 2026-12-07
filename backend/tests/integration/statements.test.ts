// Project: Via Nostra
// File: backend/tests/integration/statements.test.ts
// Purpose: Tests the owner's monthly statement through the real API and a real test
//          database: it follows a real rental from payment to a payout request and a
//          rejected payout, the numbers always add up (start + earned + returned -
//          set aside = end), other months are empty, only owners can open it, wrong
//          months are refused, and it downloads as a PDF.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { currentMonth } from '../../src/statements/monthly.js';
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

describe.skipIf(!testDatabaseConfigured)('owner monthly statement', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // An owner who earned 4,000 from one rental (5,000 less 20% commission).
  async function earned() {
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
      finance: tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id),
    };

    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
    });
    const bookingId = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: tokens.renter })).status).toBe(200);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${bookingId}/handover`,
          token: tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/confirm-receipt`, token: tokens.renter })).status).toBe(200);
    return { tokens };
  }

  const statement = (token: string, month: string) =>
    api(app, { method: 'GET', url: `/payouts/statement?month=${month}&currency=USD`, token });

  function previousMonth(): string {
    const date = new Date(Date.now() + 3 * 3_600_000);
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() - 1);
    return date.toISOString().slice(0, 7);
  }

  it('follows a rental, a payout request and a rejected payout, and always adds up', async () => {
    const s = await earned();
    const month = currentMonth();

    const first = (await statement(s.tokens.owner, month)).body.statement;
    expect(first).toMatchObject({ openingMinor: 0, earnedMinor: 4000, requestedMinor: 0, returnedMinor: 0, closingMinor: 4000 });
    expect(first.bookings).toHaveLength(1);
    expect(first.bookings[0]).toMatchObject({ car: 'Test Car', earnedMinor: 4000, commissionMinor: 1000 });
    expect(first.payouts).toHaveLength(0);

    const requested = await api(app, {
      method: 'POST',
      url: '/payouts',
      token: s.tokens.owner,
      body: { amountMinor: 3000, currency: 'USD', destination: 'M-Pesa 0712345678' },
    });
    expect(requested.status).toBe(201);
    const payoutId = requested.body.payout.id as string;

    const second = (await statement(s.tokens.owner, month)).body.statement;
    expect(second).toMatchObject({ earnedMinor: 4000, requestedMinor: 3000, returnedMinor: 0, closingMinor: 1000 });
    expect(second.payouts).toHaveLength(1);
    expect(second.payouts[0]).toMatchObject({ amountMinor: 3000, status: 'requested', code: null });

    const rejected = await api(app, {
      method: 'POST',
      url: `/admin/payouts/${payoutId}/reject`,
      token: s.tokens.finance,
      body: { reason: 'The number looks wrong' },
    });
    expect(rejected.status).toBe(200);

    const third = (await statement(s.tokens.owner, month)).body.statement;
    expect(third).toMatchObject({ requestedMinor: 3000, returnedMinor: 3000, closingMinor: 4000 });
    for (const view of [first, second, third]) {
      expect(view.openingMinor + view.earnedMinor + view.returnedMinor - view.requestedMinor).toBe(view.closingMinor);
    }
  });

  it('is empty for a month before anything happened', async () => {
    const s = await earned();
    const before = (await statement(s.tokens.owner, previousMonth())).body.statement;
    expect(before).toMatchObject({ openingMinor: 0, earnedMinor: 0, closingMinor: 0 });
    expect(before.bookings).toHaveLength(0);
  });

  it('is for owners only, and refuses wrong months', async () => {
    const s = await earned();
    expect((await statement(s.tokens.renter, currentMonth())).status).toBe(403);
    expect((await api(app, { method: 'GET', url: `/payouts/statement?month=${currentMonth()}` })).status).toBe(401);
    for (const month of ['December', '2026-13', '2999-01', '']) {
      expect((await statement(s.tokens.owner, month)).status, month).toBe(400);
    }
  });

  it('downloads as a PDF', async () => {
    const s = await earned();
    const response = await app.inject({
      method: 'GET',
      url: `/api/v1/payouts/statement.pdf?month=${currentMonth()}&currency=USD`,
      headers: { authorization: `Bearer ${s.tokens.owner}` },
      remoteAddress: '10.3.0.9',
    });
    expect(response.statusCode).toBe(200);
    expect(String(response.headers['content-type'])).toBe('application/pdf');
    expect(String(response.headers['content-disposition'])).toContain('attachment');
    expect(response.rawPayload.subarray(0, 4).toString()).toBe('%PDF');
  });
});

// File: backend/tests/integration/statements.test.ts
// END OF FILE