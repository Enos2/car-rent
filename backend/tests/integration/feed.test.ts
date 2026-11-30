// Project: Via Nostra
// File: backend/tests/integration/feed.test.ts
// Purpose: Tests the home feed through the real API and a real test database: only
//          live cars of verified owners appear, no owner can fill the feed, the limits
//          against spam hold, only owners can promote their own cars, and staff can
//          remove a promotion and block it from coming straight back.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe.skipIf(!testDatabaseConfigured)('home feed', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function owner(carCount: number) {
    await resetData();
    const person = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const cars: Array<{ id: string }> = [];
    for (let index = 0; index < carCount; index += 1) {
      cars.push(await createLiveCar(person.id, hub.id));
    }
    return { person, hub, cars, token: tokenFor(app, person.id) };
  }

  function promote(token: string, carId: string, label = 'a') {
    return api(app, {
      method: 'POST',
      url: '/promotions',
      token,
      body: { carId, headline: `Special offer ${label}`, days: 7 },
    });
  }

  it('shows a promoted live car, and stops showing it when the car is paused', async () => {
    const s = await owner(1);
    const created = await promote(s.token, s.cars[0]!.id);
    expect(created.status).toBe(201);

    const feed = await api(app, { method: 'GET', url: '/feed' });
    expect(feed.status).toBe(200);
    expect(feed.body.items).toHaveLength(1);
    expect(feed.body.items[0].car.id).toBe(s.cars[0]!.id);
    expect(feed.body.items[0].ownerId).toBeUndefined();

    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [s.cars[0]!.id]);
    const after = await api(app, { method: 'GET', url: '/feed' });
    expect(after.body.items).toHaveLength(0);
    expect(after.body.total).toBe(0);
  });

  it('shows at most two promotions of the same owner', async () => {
    const s = await owner(3);
    for (const [index, car] of s.cars.entries()) {
      expect((await promote(s.token, car.id, String(index))).status).toBe(201);
    }
    const feed = await api(app, { method: 'GET', url: '/feed' });
    expect(feed.body.items).toHaveLength(2);
    expect(feed.body.total).toBe(2);
  });

  it('allows at most three active promotions per owner, and one per car', async () => {
    const s = await owner(4);
    for (const [index, car] of s.cars.slice(0, 3).entries()) {
      expect((await promote(s.token, car.id, String(index))).status).toBe(201);
    }
    expect((await promote(s.token, s.cars[3]!.id, 'fourth')).status).toBe(409);
    expect((await promote(s.token, s.cars[0]!.id, 'again')).status).toBe(409);
  });

  it('only lets verified owners promote their own cars', async () => {
    const s = await owner(1);
    const stranger = await createUser({ roles: ['owner'] });
    const unverified = await createUser({ roles: ['owner'], verified: false });
    const renter = await createUser({ roles: ['renter'] });

    expect((await promote(tokenFor(app, stranger.id), s.cars[0]!.id)).status).toBe(404);
    expect((await promote(tokenFor(app, unverified.id), s.cars[0]!.id)).status).toBe(403);
    expect((await promote(tokenFor(app, renter.id), s.cars[0]!.id)).status).toBe(403);
    expect((await api(app, { method: 'POST', url: '/promotions', body: {} })).status).toBe(401);
  });

  it('lets staff hide a promotion and blocks it from coming straight back', async () => {
    const s = await owner(1);
    const moderator = await createUser({ roles: ['content_moderator'] });
    const moderatorToken = tokenFor(app, moderator.id);

    const created = await promote(s.token, s.cars[0]!.id);
    const promotionId = created.body.promotion.id as string;

    const refused = await api(app, {
      method: 'POST',
      url: `/admin/promotions/${promotionId}/hide`,
      token: s.token,
      body: { reason: 'I am not staff' },
    });
    expect(refused.status).toBe(403);

    const hidden = await api(app, {
      method: 'POST',
      url: `/admin/promotions/${promotionId}/hide`,
      token: moderatorToken,
      body: { reason: 'The text was misleading' },
    });
    expect(hidden.status).toBe(200);
    expect((await api(app, { method: 'GET', url: '/feed' })).body.items).toHaveLength(0);

    expect((await promote(s.token, s.cars[0]!.id, 'retry')).status).toBe(409);

    const restored = await api(app, {
      method: 'POST',
      url: `/admin/promotions/${promotionId}/show`,
      token: moderatorToken,
    });
    expect(restored.status).toBe(200);
    expect((await api(app, { method: 'GET', url: '/feed' })).body.items).toHaveLength(1);
  });
});

// File: backend/tests/integration/feed.test.ts
// END OF FILE