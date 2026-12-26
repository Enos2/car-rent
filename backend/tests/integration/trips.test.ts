// Project: Via Nostra
// File: backend/tests/integration/trips.test.ts
// Purpose: Tests a renter's trips through the real API and a real test database: a finished
//          rental costs what was paid minus what was refunded, a cancelled booking that was
//          refunded in full costs nothing and is counted as cancelled, a rental still under way is
//          counted but its held deposit is not spent yet, nobody sees another person's trips, the
//          year narrows the list, and the CSV has the same trips with the cost of a trip under way
//          left empty.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { nairobiToday } from '../../src/late/fees.js';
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

describe.skipIf(!testDatabaseConfigured)('renter trips', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const year = Number(nairobiToday().slice(0, 4));

  async function setup() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const renter = await createUser({ roles: ['renter'] });
    const stranger = await createUser({ roles: ['renter'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const carA = await createLiveCar(owner.id, hub.id);
    const carB = await createLiveCar(owner.id, hub.id);
    return {
      carA,
      carB,
      tokens: {
        owner: tokenFor(app, owner.id),
        renter: tokenFor(app, renter.id),
        stranger: tokenFor(app, stranger.id),
        manager: tokenFor(app, manager.id),
      },
    };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  const book = (s: Setup, carId: string, start: number, end: number) =>
    api(app, { method: 'POST', url: '/bookings', token: s.tokens.renter, body: { carId, startDate: addDaysIso(todayIso(), start), endDate: addDaysIso(todayIso(), end) } });

  // Pays, has the hub hand the car over and confirms receiving it.
  async function takeTheCar(s: Setup, bookingId: string): Promise<void> {
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${bookingId}/handover`,
          token: s.tokens.manager,
          body: { odometerKm: 1000, fuelLevelPercent: 80, notes: 'All fine at hand-over' },
        })
      ).status,
    ).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/confirm-receipt`, token: s.tokens.renter })).status).toBe(200);
  }

  async function giveBack(s: Setup, bookingId: string): Promise<void> {
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${bookingId}/return`,
          token: s.tokens.manager,
          body: { odometerKm: 1500, fuelLevelPercent: 60, notes: 'Returned at the hub' },
        })
      ).status,
    ).toBe(200);
  }

  const trips = (token: string, query = '') => api(app, { method: 'GET', url: `/account/trips${query}`, token });
  const csv = (token: string | undefined, query = '') =>
    app.inject({ method: 'GET', url: `/api/v1/account/trips.csv${query}`, headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('shows a finished rental as what was paid minus what was refunded', async () => {
    const s = await setup();
    const id = (await book(s, s.carA.id, 0, 1)).body.booking.id as string;
    await takeTheCar(s, id);
    await giveBack(s, id);

    const result = await trips(s.tokens.renter);
    expect(result.status).toBe(200);
    expect(result.body.year).toBe(year);
    expect(result.body.years).toContain(year);
    expect(result.body.items).toHaveLength(1);
    expect(result.body.items[0]).toMatchObject({
      id,
      status: 'completed',
      days: 1,
      currency: 'USD',
      paidMinor: 25_000,
      refundedMinor: 20_000,
      costMinor: 5_000,
      settled: true,
    });
    expect(result.body.summary).toEqual({ trips: 1, days: 1, cancelled: 0, underWay: 0, spent: [{ currency: 'USD', amountMinor: 5_000 }] });
  });

  it('counts a cancelled booking that was refunded in full as cancelled and free, and a trip under way as not spent yet', async () => {
    const s = await setup();
    const done = (await book(s, s.carA.id, 0, 1)).body.booking.id as string;
    await takeTheCar(s, done);
    await giveBack(s, done);

    const later = (await book(s, s.carB.id, 10, 11)).body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${later}/pay`, token: s.tokens.renter })).status).toBe(200);
    expect((await api(app, { method: 'POST', url: `/bookings/${later}/cancel`, token: s.tokens.renter, body: { reason: 'My plans changed' } })).status).toBe(200);
    // It was booked well ahead to get a full refund. Late in December that date is next year, so
    // move the cancelled booking into the year being listed.
    await pool.query('UPDATE bookings SET start_date = $2, end_date = $3 WHERE id = $1', [later, todayIso(), addDaysIso(todayIso(), 1)]);

    const underWay = (await book(s, s.carB.id, 0, 1)).body.booking.id as string;
    await takeTheCar(s, underWay);

    const result = await trips(s.tokens.renter);
    expect(result.body.items).toHaveLength(3);
    const byId = new Map<string, { status: string; costMinor: number; settled: boolean }>(
      result.body.items.map((item: { id: string; status: string; costMinor: number; settled: boolean }) => [item.id, item]),
    );
    expect(byId.get(later)).toMatchObject({ status: 'cancelled', costMinor: 0, settled: true });
    expect(byId.get(underWay)).toMatchObject({ status: 'in_progress', costMinor: 25_000, settled: false });
    expect(result.body.summary).toEqual({
      trips: 2,
      days: 2,
      cancelled: 1,
      underWay: 1,
      spent: [{ currency: 'USD', amountMinor: 5_000 }],
    });
  });

  it('shows nobody else\'s trips, and the year narrows the list', async () => {
    const s = await setup();
    const id = (await book(s, s.carA.id, 0, 1)).body.booking.id as string;
    await takeTheCar(s, id);
    expect((await trips(s.tokens.stranger)).body.items).toEqual([]);
    expect((await trips(s.tokens.owner)).body.items).toEqual([]);
    const other = await trips(s.tokens.renter, '?year=2021');
    expect(other.body.items).toEqual([]);
    expect(other.body.summary).toEqual({ trips: 0, days: 0, cancelled: 0, underWay: 0, spent: [] });
    expect(other.body.years).toContain(year);
    expect((await api(app, { method: 'GET', url: '/account/trips' })).status).toBe(401);
    expect((await trips(s.tokens.renter, '?year=1900')).status).toBe(400);
  });

  it('gives the same trips as a CSV, leaving the cost of a trip under way empty', async () => {
    const s = await setup();
    const done = (await book(s, s.carA.id, 0, 1)).body.booking.id as string;
    await takeTheCar(s, done);
    await giveBack(s, done);
    const underWay = (await book(s, s.carB.id, 0, 1)).body.booking.id as string;
    await takeTheCar(s, underWay);

    const result = await csv(s.tokens.renter);
    expect(result.statusCode).toBe(200);
    expect(String(result.headers['content-type'])).toContain('text/csv');
    expect(String(result.headers['content-disposition'])).toContain(`via-nostra-trips-${year}.csv`);
    expect(result.body.charCodeAt(0)).toBe(0xfeff);
    const lines = result.body.slice(1).split('\r\n').filter((line) => line.length > 0);
    expect(lines[0]).toBe('Date,Return date,Car,Plate,City,Days,Status,Paid,Refunded,Cost,Currency');
    expect(lines).toHaveLength(3);
    expect(lines.some((line) => line.includes(',Completed,250,200,50,USD'))).toBe(true);
    expect(lines.some((line) => line.includes(',Under way,250,0,,USD'))).toBe(true);

    expect((await csv(s.tokens.stranger)).body.slice(1).split('\r\n').filter((line) => line.length > 0)).toHaveLength(1);
    expect((await csv(undefined)).statusCode).toBe(401);
  });
});

// File: backend/tests/integration/trips.test.ts
// END OF FILE