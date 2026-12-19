// Project: Via Nostra
// File: backend/tests/integration/owner-profile.test.ts
// Purpose: Tests the public owner profile through the real API and a real test database: the
//          name shown (first name only for a person, the company name for a company), the rating
//          counting only visible renter ratings, the completed rentals, the latest reviews with
//          their car, only cars that can be rented now, nothing private in the answer, the short
//          summary for a car's page, an owner with no reviews yet, and the cases that give
//          nothing (an unknown owner, someone who is not an owner, a suspended owner, a car that
//          is not live, a bad id).

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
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

describe.skipIf(!testDatabaseConfigured)('owner profiles', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function setup() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const renter = await createUser({ roles: ['renter'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    await pool.query(`UPDATE users SET full_name = 'Wanjiru Kamau' WHERE id = $1`, [owner.id]);
    await pool.query(`UPDATE users SET full_name = 'Brian Otieno' WHERE id = $1`, [renter.id]);
    return {
      owner,
      renter,
      hub,
      tokens: { renter: tokenFor(app, renter.id), manager: tokenFor(app, manager.id) },
    };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  // A rental of a car that goes all the way to the car being returned.
  async function completeRental(s: Setup, carId: string): Promise<string> {
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.tokens.renter,
      body: { carId, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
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
    expect(
      (
        await api(app, {
          method: 'POST',
          url: `/admin/bookings/${id}/return`,
          token: s.tokens.manager,
          body: { odometerKm: 1500, fuelLevelPercent: 60, notes: 'Returned at the hub' },
        })
      ).status,
    ).toBe(200);
    return id;
  }

  async function addReview(
    s: Setup,
    bookingId: string,
    carId: string,
    options: { rating: number; comment?: string; hidden?: boolean; direction?: 'renter_to_owner' | 'owner_to_renter' },
  ) {
    const direction = options.direction ?? 'renter_to_owner';
    await pool.query(
      `INSERT INTO reviews (booking_id, car_id, author_id, subject_id, direction, rating, comment, is_hidden)
       VALUES ($1, $2, $3, $4, $5::review_direction, $6, $7, $8)`,
      [
        bookingId,
        carId,
        direction === 'renter_to_owner' ? s.renter.id : s.owner.id,
        direction === 'renter_to_owner' ? s.owner.id : s.renter.id,
        direction,
        options.rating,
        options.comment ?? null,
        options.hidden ?? false,
      ],
    );
  }

  const profile = (ownerId: string, query = '') =>
    api(app, { method: 'GET', url: `/owners/${ownerId}${query}` });

  it('shows the name, the rating from visible renter ratings only, the completed rentals and the reviews', async () => {
    const s = await setup();
    const a = await createLiveCar(s.owner.id, s.hub.id);
    const b = await createLiveCar(s.owner.id, s.hub.id);
    const c = await createLiveCar(s.owner.id, s.hub.id);
    const bookingA = await completeRental(s, a.id);
    const bookingB = await completeRental(s, b.id);
    const bookingC = await completeRental(s, c.id);

    await addReview(s, bookingA, a.id, { rating: 5, comment: 'Spotless car, easy hand-over' });
    await addReview(s, bookingB, b.id, { rating: 3, comment: 'Fine, a little late' });
    await addReview(s, bookingC, c.id, { rating: 1, comment: 'Hidden by staff', hidden: true });
    // The owner's own rating of the renter never counts toward the owner.
    await addReview(s, bookingA, a.id, { rating: 1, direction: 'owner_to_renter', comment: 'About the renter' });
    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [c.id]);

    const result = await profile(s.owner.id);
    expect(result.status).toBe(200);
    const body = result.body;
    expect(body.owner).toMatchObject({ id: s.owner.id, displayName: 'Wanjiru', accountType: 'individual' });
    expect(typeof body.owner.memberSince).toBe('string');
    expect(body.rating).toEqual({ average: 4, count: 2 });
    expect(body.completedRentals).toBe(3);

    expect(body.reviews).toHaveLength(2);
    const comments = body.reviews.map((review: { comment: string }) => review.comment).sort();
    expect(comments).toEqual(['Fine, a little late', 'Spotless car, easy hand-over']);
    expect(body.reviews[0]).toMatchObject({ authorFirstName: 'Brian' });
    expect(body.reviews[0].carMake).toBeTruthy();

    // Only cars that can be rented now, and nothing private.
    expect(body.cars.map((car: { id: string }) => car.id).sort()).toEqual([a.id, b.id].sort());
    expect(body.cars[0]).toMatchObject({ currency: 'USD', dailyPriceMinor: 5000 });
    expect(JSON.stringify(body)).not.toContain('@');
    expect(JSON.stringify(body)).not.toContain('Kamau');
    expect(JSON.stringify(body)).not.toContain('Otieno');
  });

  it('shows the company name for a company, and an empty profile for an owner with no reviews yet', async () => {
    const s = await setup();
    await pool.query(`UPDATE users SET account_type = 'company', company_name = 'Acme Rentals' WHERE id = $1`, [s.owner.id]);
    await createLiveCar(s.owner.id, s.hub.id);
    const result = await profile(s.owner.id);
    expect(result.status).toBe(200);
    expect(result.body.owner).toMatchObject({ displayName: 'Acme Rentals', accountType: 'company' });
    expect(result.body.rating).toEqual({ average: null, count: 0 });
    expect(result.body.completedRentals).toBe(0);
    expect(result.body.reviews).toEqual([]);
    expect(result.body.cars).toHaveLength(1);
  });

  it('pages through the reviews', async () => {
    const s = await setup();
    const car = await createLiveCar(s.owner.id, s.hub.id);
    const booking = await completeRental(s, car.id);
    await addReview(s, booking, car.id, { rating: 4, comment: 'Good' });
    expect((await profile(s.owner.id, '?limit=1')).body.reviews).toHaveLength(1);
    expect((await profile(s.owner.id, '?limit=1&offset=1')).body.reviews).toHaveLength(0);
    expect((await profile(s.owner.id, '?limit=0')).status).toBe(400);
  });

  it('gives a short summary of the owner of a car for its page', async () => {
    const s = await setup();
    const car = await createLiveCar(s.owner.id, s.hub.id);
    const booking = await completeRental(s, car.id);
    await addReview(s, booking, car.id, { rating: 5, comment: 'Great' });

    const summary = await api(app, { method: 'GET', url: `/cars/${car.id}/owner` });
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({
      owner: { id: s.owner.id, displayName: 'Wanjiru' },
      rating: { average: 5, count: 1 },
      completedRentals: 1,
    });
    expect(summary.body.reviews).toBeUndefined();

    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [car.id]);
    expect((await api(app, { method: 'GET', url: `/cars/${car.id}/owner` })).status).toBe(404);
  });

  it('gives nothing for an unknown owner, someone who is not an owner, or a suspended owner', async () => {
    const s = await setup();
    await createLiveCar(s.owner.id, s.hub.id);
    expect((await profile('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await profile(s.renter.id)).status).toBe(404);
    expect((await profile('not-an-id')).status).toBe(400);
    expect((await profile(s.owner.id)).status).toBe(200);
    await pool.query(`UPDATE users SET is_active = false WHERE id = $1`, [s.owner.id]);
    expect((await profile(s.owner.id)).status).toBe(404);
  });
});

// File: backend/tests/integration/owner-profile.test.ts
// END OF FILE