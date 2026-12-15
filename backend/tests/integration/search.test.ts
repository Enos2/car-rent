// Project: Via Nostra
// File: backend/tests/integration/search.test.ts
// Purpose: Tests the public search of cars through the real API and a real test database:
//          only live cars from verified owners show, a search by dates leaves out cars that
//          are booked or held while someone pays (and brings them back when the hold runs
//          out), dates that start where another booking ends still work, the price for the
//          whole period is worked out, the length of the rental must suit the car, the
//          filters and sorting work, and wrong searches are refused.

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

describe.skipIf(!testDatabaseConfigured)('searching cars', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  // Two live cars: a cheap Toyota and a dearer Mazda.
  async function setup() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const renter = await createUser({ roles: ['renter'] });
    const hub = await createHub();
    const cheap = await createLiveCar(owner.id, hub.id);
    const dear = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET make = 'Toyota', model = 'Corolla', daily_price_minor = 5000 WHERE id = $1`, [cheap.id]);
    await pool.query(`UPDATE cars SET make = 'Mazda', model = 'Demio', daily_price_minor = 9000 WHERE id = $1`, [dear.id]);
    return { owner, cheap, dear, renterToken: tokenFor(app, renter.id) };
  }

  const search = (query = '') => api(app, { method: 'GET', url: `/cars${query ? `?${query}` : ''}` });
  const ids = (body: { items: Array<{ id: string }> }): string[] => body.items.map((car) => car.id).sort();

  async function book(token: string, carId: string, start: number, end: number) {
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token,
      body: { carId, startDate: day(start), endDate: day(end) },
    });
    expect(created.status).toBe(201);
    return created.body.booking.id as string;
  }

  it('lists the live cars to anyone, with no login', async () => {
    const s = await setup();
    const result = await search();
    expect(result.status).toBe(200);
    expect(result.body.total).toBe(2);
    expect(ids(result.body)).toEqual([s.cheap.id, s.dear.id].sort());
    expect(result.body.items[0].pricing).toBeUndefined();
  });

  it('leaves out cars that are not live, or whose owner is not verified', async () => {
    const s = await setup();
    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [s.dear.id]);
    expect(ids((await search()).body)).toEqual([s.cheap.id]);

    await pool.query(`UPDATE users SET verification_status = 'unverified' WHERE id = $1`, [s.owner.id]);
    expect((await search()).body.total).toBe(0);
  });

  it('works out the price for the whole period when dates are given', async () => {
    const s = await setup();
    const result = await search(`startDate=${day(3)}&endDate=${day(5)}`);
    expect(result.status).toBe(200);
    expect(result.body.period).toMatchObject({ startDate: day(3), endDate: day(5), days: 2 });
    const cheap = result.body.items.find((car: { id: string }) => car.id === s.cheap.id);
    expect(cheap.pricing).toEqual({ days: 2, subtotalMinor: 10_000, depositMinor: 20_000, totalMinor: 30_000 });
    const dear = result.body.items.find((car: { id: string }) => car.id === s.dear.id);
    expect(dear.pricing).toMatchObject({ days: 2, subtotalMinor: 18_000 });
  });

  it('leaves out a car that is booked, but not for dates that start where the booking ends', async () => {
    const s = await setup();
    const bookingId = await book(s.renterToken, s.cheap.id, 3, 5);
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: s.renterToken })).status).toBe(200);

    expect(ids((await search(`startDate=${day(4)}&endDate=${day(6)}`)).body)).toEqual([s.dear.id]);
    expect(ids((await search(`startDate=${day(2)}&endDate=${day(4)}`)).body)).toEqual([s.dear.id]);
    expect(ids((await search(`startDate=${day(5)}&endDate=${day(7)}`)).body)).toEqual([s.cheap.id, s.dear.id].sort());
    expect(ids((await search(`startDate=${day(1)}&endDate=${day(3)}`)).body)).toEqual([s.cheap.id, s.dear.id].sort());
  });

  it('holds a car while someone is paying, and releases it when the hold runs out', async () => {
    const s = await setup();
    const bookingId = await book(s.renterToken, s.cheap.id, 3, 5);
    expect(ids((await search(`startDate=${day(3)}&endDate=${day(5)}`)).body)).toEqual([s.dear.id]);

    await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [bookingId]);
    expect(ids((await search(`startDate=${day(3)}&endDate=${day(5)}`)).body)).toEqual([s.cheap.id, s.dear.id].sort());
  });

  it('only shows cars whose rules allow that many days', async () => {
    const s = await setup();
    await pool.query(`UPDATE cars SET max_rental_days = 3 WHERE id = $1`, [s.cheap.id]);
    expect(ids((await search(`startDate=${day(3)}&endDate=${day(6)}`)).body)).toEqual([s.cheap.id, s.dear.id].sort());
    expect(ids((await search(`startDate=${day(3)}&endDate=${day(7)}`)).body)).toEqual([s.dear.id]);

    await pool.query(`UPDATE cars SET min_rental_days = 2 WHERE id = $1`, [s.dear.id]);
    expect(ids((await search(`startDate=${day(3)}&endDate=${day(4)}`)).body)).toEqual([s.cheap.id]);
  });

  it('filters by city, make and price, and sorts by price', async () => {
    const s = await setup();
    expect((await search('city=Test%20City')).body.total).toBe(2);
    expect((await search('city=Nowhere')).body.total).toBe(0);
    expect(ids((await search('make=maz')).body)).toEqual([s.dear.id]);
    expect(ids((await search('maxDailyPriceMinor=6000')).body)).toEqual([s.cheap.id]);
    expect(ids((await search('minDailyPriceMinor=6000')).body)).toEqual([s.dear.id]);

    const ascending = await search('sort=price_asc');
    expect(ascending.body.items.map((car: { id: string }) => car.id)).toEqual([s.cheap.id, s.dear.id]);
    const descending = await search('sort=price_desc');
    expect(descending.body.items.map((car: { id: string }) => car.id)).toEqual([s.dear.id, s.cheap.id]);
  });

  it('refuses searches that make no sense', async () => {
    await setup();
    expect((await search(`startDate=${day(3)}`)).status).toBe(400);
    expect((await search(`endDate=${day(3)}`)).status).toBe(400);
    expect((await search(`startDate=${day(5)}&endDate=${day(3)}`)).status).toBe(400);
    expect((await search(`startDate=${day(3)}&endDate=${day(3)}`)).status).toBe(400);
    expect((await search('startDate=tomorrow&endDate=nextweek')).status).toBe(400);
    expect((await search('sort=cheapest')).status).toBe(400);
  });
});

// File: backend/tests/integration/search.test.ts
// END OF FILE