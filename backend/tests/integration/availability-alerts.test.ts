// Project: Via Nostra
// File: backend/tests/integration/availability-alerts.test.ts
// Purpose: Tests availability alerts through the real API and a real test database: a renter
//          asks to be told when booked dates free up, is refused when the dates are already free,
//          for their own car, for the past, for a length that does not suit the car or past the
//          limit of 10, is told once when a cancellation, an expired payment hold or a lifted
//          owner block frees the dates (the notification opens the car with the dates), alerts
//          for dates that passed are removed, and only the person who made an alert can see or
//          remove it.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runAvailabilityAlerts } from '../../src/alerts/service.js';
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

describe.skipIf(!testDatabaseConfigured)('availability alerts', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  // Renter A holds the car on days 3 to 5 (paid, or only held while paying); renter B wants it.
  async function setup(pay = true) {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const renterA = await createUser({ roles: ['renter'] });
    const renterB = await createUser({ roles: ['renter'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET min_rental_days = 1, max_rental_days = 10 WHERE id = $1`, [car.id]);
    const tokens = {
      owner: tokenFor(app, owner.id),
      a: tokenFor(app, renterA.id),
      b: tokenFor(app, renterB.id),
    };
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.a,
      body: { carId: car.id, startDate: day(3), endDate: day(5) },
    });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    if (pay) {
      expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: tokens.a })).status).toBe(200);
    }
    return { owner, renterA, renterB, car, tokens, bookingId };
  }
  type Scenario = Awaited<ReturnType<typeof setup>>;

  const ask = (s: Scenario, start: number, end: number, token = s.tokens.b) =>
    api(app, { method: 'POST', url: `/cars/${s.car.id}/alerts`, token, body: { startDate: day(start), endDate: day(end) } });

  async function told(userId: string): Promise<Array<{ title: string; body: string; link: string }>> {
    const result = await pool.query<{ title: string; body: string; link: string }>(
      `SELECT title, body, link FROM notifications WHERE user_id = $1 AND title = 'The dates you wanted are free'`,
      [userId],
    );
    return result.rows;
  }

  it('lets a renter ask to be told when booked dates free up, and asking again is harmless', async () => {
    const s = await setup();
    const first = await ask(s, 3, 5);
    expect(first.status).toBe(201);
    const again = await ask(s, 3, 5);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);

    const list = await api(app, { method: 'GET', url: '/alerts', token: s.tokens.b });
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ carId: s.car.id, startDate: day(3), endDate: day(5), notifiedAt: null });
    expect((await api(app, { method: 'GET', url: '/alerts', token: s.tokens.a })).body.items).toHaveLength(0);
    expect((await api(app, { method: 'GET', url: '/alerts' })).status).toBe(401);
  });

  it('refuses dates that are free, your own car, the past, a bad length, a login-less visitor and too many alerts', async () => {
    const s = await setup();
    const free = await ask(s, 10, 12);
    expect(free.status).toBe(409);
    expect(free.body.message).toContain('already free');

    expect((await ask(s, 3, 5, s.tokens.owner)).status).toBe(403);
    expect((await ask(s, -2, -1)).status).toBe(400);
    expect((await ask(s, 4, 4)).status).toBe(400);
    expect((await api(app, { method: 'POST', url: `/cars/${s.car.id}/alerts`, body: { startDate: day(3), endDate: day(5) } })).status).toBe(401);
    expect((await api(app, { method: 'POST', url: '/cars/00000000-0000-4000-8000-000000000000/alerts', token: s.tokens.b, body: { startDate: day(3), endDate: day(5) } })).status).toBe(404);

    await pool.query(`UPDATE cars SET min_rental_days = 2, max_rental_days = 4 WHERE id = $1`, [s.car.id]);
    expect((await ask(s, 3, 4)).status).toBe(400);
    expect((await ask(s, 3, 9)).status).toBe(400);
    await pool.query(`UPDATE cars SET min_rental_days = 1, max_rental_days = 10 WHERE id = $1`, [s.car.id]);

    for (let index = 0; index < 10; index += 1) {
      await pool.query(
        `INSERT INTO availability_alerts (user_id, car_id, start_date, end_date) VALUES ($1, $2, $3::date, $4::date)`,
        [s.renterB.id, s.car.id, day(20 + index), day(22 + index)],
      );
    }
    const eleventh = await ask(s, 3, 5);
    expect(eleventh.status).toBe(409);
    expect(eleventh.body.message).toContain('10');
  });

  it('tells the renter once when a cancellation frees the dates, and the message opens the car with those dates', async () => {
    const s = await setup();
    await ask(s, 3, 5);
    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 0 });
    expect(await told(s.renterB.id)).toHaveLength(0);

    const cancelled = await api(app, {
      method: 'POST',
      url: `/bookings/${s.bookingId}/cancel`,
      token: s.tokens.a,
      body: { reason: 'My plans changed' },
    });
    expect(cancelled.status).toBe(200);

    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 1 });
    const messages = await told(s.renterB.id);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.body).toContain(`free from ${day(3)} to ${day(5)}`);
    expect(messages[0]?.link).toBe(`/cars/${s.car.id}?start=${day(3)}&end=${day(5)}`);

    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 0 });
    expect(await told(s.renterB.id)).toHaveLength(1);
    const list = await api(app, { method: 'GET', url: '/alerts', token: s.tokens.b });
    expect(list.body.items[0].notifiedAt).not.toBeNull();
  });

  it('also notices when a payment hold runs out', async () => {
    const s = await setup(false);
    expect((await ask(s, 3, 5)).status).toBe(201);
    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 0 });
    await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [s.bookingId]);
    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 1 });
    expect(await told(s.renterB.id)).toHaveLength(1);
  });

  it('also notices when the owner lifts a block', async () => {
    const s = await setup();
    await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/cancel`, token: s.tokens.a, body: { reason: 'My plans changed' } });
    const blocked = await api(app, {
      method: 'POST',
      url: `/cars/${s.car.id}/blocks`,
      token: s.tokens.owner,
      body: { startDate: day(3), endDate: day(5) },
    });
    expect(blocked.status).toBe(201);
    expect((await ask(s, 3, 5)).status).toBe(201);
    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 0 });

    const blocks = await api(app, { method: 'GET', url: `/cars/${s.car.id}/blocks`, token: s.tokens.owner });
    const blockId = blocks.body.items[0].id as string;
    expect((await api(app, { method: 'DELETE', url: `/cars/${s.car.id}/blocks/${blockId}`, token: s.tokens.owner })).status).toBeLessThan(300);
    expect(await runAvailabilityAlerts()).toMatchObject({ notified: 1 });
  });

  it('forgets alerts whose dates have passed', async () => {
    const s = await setup();
    await pool.query(
      `INSERT INTO availability_alerts (user_id, car_id, start_date, end_date) VALUES ($1, $2, $3::date, $4::date)`,
      [s.renterB.id, s.car.id, day(-3), day(-1)],
    );
    const counts = await runAvailabilityAlerts();
    expect(counts.removed).toBe(1);
    expect(counts.notified).toBe(0);
    const left = await pool.query(`SELECT 1 FROM availability_alerts`);
    expect(left.rowCount).toBe(0);
  });

  it('lets only the person who asked remove an alert', async () => {
    const s = await setup();
    const made = await ask(s, 3, 5);
    const id = made.body.id as string;
    expect((await api(app, { method: 'DELETE', url: `/alerts/${id}`, token: s.tokens.a })).status).toBe(404);
    expect((await api(app, { method: 'DELETE', url: `/alerts/${id}`, token: s.tokens.b })).status).toBe(204);
    expect((await api(app, { method: 'DELETE', url: `/alerts/${id}`, token: s.tokens.b })).status).toBe(404);
    expect((await api(app, { method: 'GET', url: '/alerts', token: s.tokens.b })).body.items).toHaveLength(0);
  });
});

// File: backend/tests/integration/availability-alerts.test.ts
// END OF FILE