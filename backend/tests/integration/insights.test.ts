// Project: Via Nostra
// File: backend/tests/integration/insights.test.ts
// Purpose: Tests the owner's insights through the real API and a real test database: a real
//          rental (booked, paid, handed over, confirmed) shows up as earnings, a booking
//          and a busy car this month, a car with no rentals shows zeros, other currencies
//          and cancelled bookings are left out, and only owners can see it.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { lastMonths } from '../../src/insights/months.js';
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

describe.skipIf(!testDatabaseConfigured)('owner insights', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function setup() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const busy = await createLiveCar(owner.id, hub.id);
    const idle = await createLiveCar(owner.id, hub.id);
    return {
      busy,
      idle,
      tokens: {
        renter: tokenFor(app, renter.id),
        owner: tokenFor(app, owner.id),
        manager: tokenFor(app, manager.id),
      },
    };
  }

  // A rental that starts today and goes all the way to the owner being paid.
  async function earnFromRental(s: Awaited<ReturnType<typeof setup>>): Promise<string> {
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId: s.busy.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
    });
    expect(created.status).toBe(201);
    const id = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${id}/handover`,
          token: s.tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${id}/confirm-receipt`, token: s.tokens.renter })).status).toBe(200);
    return id;
  }

  it('shows a real rental as earnings, a booking and a busy car', async () => {
    const s = await setup();
    await earnFromRental(s);

    const result = await api(app, { method: 'GET', url: '/owner/insights', token: s.tokens.owner });
    expect(result.status).toBe(200);
    const body = result.body;
    expect(body.currency).toBe('USD');
    expect(body.currencies).toEqual(['USD']);
    expect(body.months).toHaveLength(6);
    expect(body.months.map((row: { month: string }) => row.month)).toEqual(lastMonths(6));
    expect(body.months.at(-1)).toMatchObject({ earnedMinor: 4000, bookings: 1 });
    expect(body.months.slice(0, -1).every((row: { earnedMinor: number }) => row.earnedMinor === 0)).toBe(true);
    expect(body.totals).toEqual({ earnedMinor: 4000, bookings: 1 });

    expect(body.cars).toHaveLength(2);
    expect(body.cars[0]).toMatchObject({ id: s.busy.id, bookings: 1, earnedMinor: 4000, rentedDays: 1, occupancyPercent: 1 });
    expect(body.cars[1]).toMatchObject({ id: s.idle.id, bookings: 0, earnedMinor: 0, rentedDays: 0, occupancyPercent: 0 });
  });

  it('is zero for an owner with nothing yet, and respects the number of months and the currency', async () => {
    const s = await setup();
    const empty = await api(app, { method: 'GET', url: '/owner/insights?months=3&currency=KES', token: s.tokens.owner });
    expect(empty.body.currency).toBe('KES');
    expect(empty.body.months).toHaveLength(3);
    expect(empty.body.totals).toEqual({ earnedMinor: 0, bookings: 0 });

    await earnFromRental(s);
    const other = await api(app, { method: 'GET', url: '/owner/insights?currency=KES', token: s.tokens.owner });
    expect(other.body.totals).toEqual({ earnedMinor: 0, bookings: 0 });
    expect(other.body.cars.every((car: { earnedMinor: number }) => car.earnedMinor === 0)).toBe(true);
  });

  it('leaves out a cancelled booking', async () => {
    const s = await setup();
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId: s.busy.id, startDate: addDaysIso(todayIso(), 5), endDate: addDaysIso(todayIso(), 6) },
    });
    const id = created.body.booking.id as string;
    await api(app, { method: 'POST', url: `/bookings/${id}/pay`, token: s.tokens.renter });
    await api(app, { method: 'POST', url: `/bookings/${id}/cancel`, token: s.tokens.owner, body: { reason: 'The car needs repairs' } });

    const result = await api(app, { method: 'GET', url: '/owner/insights', token: s.tokens.owner });
    expect(result.body.totals.bookings).toBe(0);
    expect(result.body.cars.find((car: { id: string }) => car.id === s.busy.id).bookings).toBe(0);
  });

  it('is for owners only, with sensible limits', async () => {
    const s = await setup();
    expect((await api(app, { method: 'GET', url: '/owner/insights', token: s.tokens.renter })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/owner/insights' })).status).toBe(401);
    expect((await api(app, { method: 'GET', url: '/owner/insights?months=0', token: s.tokens.owner })).status).toBe(400);
    expect((await api(app, { method: 'GET', url: '/owner/insights?months=13', token: s.tokens.owner })).status).toBe(400);
    expect((await api(app, { method: 'GET', url: '/owner/insights?currency=XX', token: s.tokens.owner })).status).toBe(400);
  });
});

// File: backend/tests/integration/insights.test.ts
// END OF FILE