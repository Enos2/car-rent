// Project: Via Nostra
// File: backend/tests/integration/sitemap.test.ts
// Purpose: Tests the list of public pages for search engines through the real API and a real test
//          database: only cars that can be rented now are listed (not paused cars, not cars at a
//          closed hub, not cars of owners who are not verified), owners appear once even with
//          several cars and only when they have a car to rent, every entry has a date, it needs
//          no login, caches may keep it, and nothing private is in it.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import {
  createHub,
  createLiveCar,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('sitemap', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  it('lists only cars and owners that can be found by renters', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const unverified = await createUser({ roles: ['owner'] });
    const pausedOwner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const closedHub = await pool.query<{ id: string }>(
      `INSERT INTO hubs (name, city, country_code, address, is_active) VALUES ('Closed Hub', 'Mombasa', 'KE', 'Nyali Rd', false)
       RETURNING id`,
    );

    const first = await createLiveCar(owner.id, hub.id);
    const second = await createLiveCar(owner.id, hub.id);
    const hidden = await createLiveCar(unverified.id, hub.id);
    await pool.query(`UPDATE users SET verification_status = 'unverified' WHERE id = $1`, [unverified.id]);
    const paused = await createLiveCar(pausedOwner.id, hub.id);
    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [paused.id]);
    const atClosedHub = await createLiveCar(owner.id, closedHub.rows[0]?.id ?? hub.id);

    const result = await app.inject({ method: 'GET', url: '/api/v1/sitemap' });
    expect(result.statusCode).toBe(200);
    expect(String(result.headers['cache-control'])).toContain('max-age=600');
    const body = JSON.parse(result.body) as {
      cars: Array<{ id: string; updatedAt: string }>;
      owners: Array<{ id: string; updatedAt: string }>;
    };

    const carIds = body.cars.map((car) => car.id);
    expect(carIds.sort()).toEqual([first.id, second.id].sort());
    expect(carIds).not.toContain(hidden.id);
    expect(carIds).not.toContain(paused.id);
    expect(carIds).not.toContain(atClosedHub.id);

    // One owner, even though they have two cars to rent.
    expect(body.owners.map((entry) => entry.id)).toEqual([owner.id]);
    for (const entry of [...body.cars, ...body.owners]) {
      expect(Number.isNaN(Date.parse(entry.updatedAt))).toBe(false);
    }

    // Nothing private is given.
    expect(result.body).not.toContain('@');
    expect(result.body).not.toContain('email');
    expect(result.body).not.toContain('phone');
  });

  it('is empty, not an error, when nothing can be rented yet', async () => {
    await resetData();
    const result = await app.inject({ method: 'GET', url: '/api/v1/sitemap' });
    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ cars: [], owners: [] });
  });
});

// File: backend/tests/integration/sitemap.test.ts
// END OF FILE