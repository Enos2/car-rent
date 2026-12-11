// Project: Via Nostra
// File: backend/tests/integration/favourites.test.ts
// Purpose: Tests saved cars through the real API and a real test database: saving and
//          removing are safe to repeat, each person sees only their own list, a car that
//          stops being bookable leaves the list, a car that is not live cannot be saved,
//          a visitor who is not logged in gets nothing, and the list is erased when an
//          account is deleted.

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

describe.skipIf(!testDatabaseConfigured)('saved cars', () => {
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
    const hub = await createHub();
    const carA = await createLiveCar(owner.id, hub.id);
    const carB = await createLiveCar(owner.id, hub.id);
    return {
      owner,
      renter,
      carA,
      carB,
      renterToken: tokenFor(app, renter.id),
      otherToken: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
  }

  const save = (token: string, carId: string) =>
    api(app, { method: 'PUT', url: `/cars/${carId}/favourite`, token });
  const unsave = (token: string, carId: string) =>
    api(app, { method: 'DELETE', url: `/cars/${carId}/favourite`, token });
  const list = (token: string) => api(app, { method: 'GET', url: '/favourites', token });

  it('saves and removes cars, and both are safe to repeat', async () => {
    const s = await setup();
    expect((await save(s.renterToken, s.carA.id)).body.favourited).toBe(true);
    expect((await save(s.renterToken, s.carA.id)).body.favourited).toBe(true);
    const status = await api(app, { method: 'GET', url: `/cars/${s.carA.id}/favourite`, token: s.renterToken });
    expect(status.body.favourited).toBe(true);
    expect((await list(s.renterToken)).body.items).toHaveLength(1);

    expect((await unsave(s.renterToken, s.carA.id)).body.favourited).toBe(false);
    expect((await unsave(s.renterToken, s.carA.id)).status).toBe(200);
    expect((await list(s.renterToken)).body.total).toBe(0);
  });

  it('lists the newest first, with the car details, and only for the person who saved them', async () => {
    const s = await setup();
    await save(s.renterToken, s.carA.id);
    await save(s.renterToken, s.carB.id);

    const mine = await list(s.renterToken);
    expect(mine.body.items.map((car: { id: string }) => car.id)).toEqual([s.carB.id, s.carA.id]);
    expect(mine.body.items[0]).toMatchObject({ make: 'Test', model: 'Car', hub: { city: 'Test City' } });
    expect((await list(s.otherToken)).body.items).toHaveLength(0);
  });

  it('drops a car from the list when it stops being bookable, and refuses to save one that is not live', async () => {
    const s = await setup();
    await save(s.renterToken, s.carA.id);
    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [s.carA.id]);
    expect((await list(s.renterToken)).body.items).toHaveLength(0);
    expect((await save(s.renterToken, s.carA.id)).status).toBe(404);
    expect((await save(s.renterToken, '00000000-0000-4000-8000-000000000000')).status).toBe(404);

    await pool.query(`UPDATE cars SET status = 'live' WHERE id = $1`, [s.carA.id]);
    expect((await list(s.renterToken)).body.items).toHaveLength(1);
  });

  it('needs a login', async () => {
    const s = await setup();
    expect((await api(app, { method: 'GET', url: '/favourites' })).status).toBe(401);
    expect((await api(app, { method: 'PUT', url: `/cars/${s.carA.id}/favourite` })).status).toBe(401);
    expect((await api(app, { method: 'DELETE', url: `/cars/${s.carA.id}/favourite` })).status).toBe(401);
  });

  it('erases the list when an account is deleted', async () => {
    const s = await setup();
    await save(s.renterToken, s.carA.id);
    await pool.query(`UPDATE users SET deleted_at = now() WHERE id = $1`, [s.renter.id]);
    const left = await pool.query(`SELECT 1 FROM favourites WHERE user_id = $1`, [s.renter.id]);
    expect(left.rowCount).toBe(0);
  });
});

// File: backend/tests/integration/favourites.test.ts
// END OF FILE