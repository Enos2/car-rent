// Project: Via Nostra
// File: backend/tests/integration/onboarding.test.ts
// Purpose: Tests the owner's getting-started checklist through the real API and a real test
//          database: a new owner who is not verified and has no car, a car that is a draft with
//          nothing uploaded (and what is missing), a car sent back with the reason, a car waiting
//          for the hub (with the hub's name), a live car, and that only owners get a checklist.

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

type Step = { key: string; done: boolean; waiting: boolean; detail: string; link: string };

describe.skipIf(!testDatabaseConfigured)('owner checklist', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const checklist = (token: string) => api(app, { method: 'GET', url: '/owner/checklist', token });
  const step = (body: { steps: Step[] }, key: string): Step => {
    const found = body.steps.find((item) => item.key === key);
    if (!found) {
      throw new Error(`No step ${key}`);
    }
    return found;
  };

  it('shows a new owner with no car and no identity check as having done nothing about them', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    await pool.query(`UPDATE users SET verification_status = 'unverified' WHERE id = $1`, [owner.id]);
    const result = await checklist(tokenFor(app, owner.id));
    expect(result.status).toBe(200);
    expect(result.body.total).toBe(8);
    expect(result.body.car).toBeNull();
    expect(step(result.body, 'identity')).toMatchObject({ done: false, waiting: false, link: '/verify' });
    expect(step(result.body, 'car')).toMatchObject({ done: false, link: '/owner/cars/new' });
    expect(step(result.body, 'live').done).toBe(false);
    expect(result.body.complete).toBe(false);
  });

  it('shows what is missing from a draft car', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET status = 'draft' WHERE id = $1`, [car.id]);
    await pool.query(`DELETE FROM car_documents WHERE car_id = $1`, [car.id]);
    await pool.query(`DELETE FROM car_photos WHERE car_id = $1`, [car.id]);

    const result = await checklist(tokenFor(app, owner.id));
    expect(result.body.car).toMatchObject({ id: car.id });
    expect(step(result.body, 'car').done).toBe(true);
    expect(step(result.body, 'materials')).toMatchObject({ done: false, link: `/owner/cars/${car.id}` });
    expect(step(result.body, 'materials').detail).toContain('Still needed');
    expect(step(result.body, 'materials').detail).toContain('the logbook');
    expect(step(result.body, 'review').done).toBe(false);
  });

  it('shows the reason a car was sent back', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    await pool.query(`UPDATE cars SET status = 'rejected', rejection_reason = 'The plate photo is unclear' WHERE id = $1`, [car.id]);
    const result = await checklist(tokenFor(app, owner.id));
    expect(step(result.body, 'review').done).toBe(false);
    expect(step(result.body, 'review').detail).toContain('The plate photo is unclear');
  });

  it('names the hub when the car is waiting to be brought there, and waits for our team when it is being checked', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    await pool.query(`UPDATE hubs SET name = 'Westlands Hub' WHERE id = $1`, [hub.id]);
    const car = await createLiveCar(owner.id, hub.id);

    await pool.query(`UPDATE cars SET status = 'submitted' WHERE id = $1`, [car.id]);
    const checking = await checklist(tokenFor(app, owner.id));
    expect(step(checking.body, 'review').done).toBe(true);
    expect(step(checking.body, 'approval')).toMatchObject({ done: false, waiting: true });

    await pool.query(`UPDATE cars SET status = 'awaiting_dropoff' WHERE id = $1`, [car.id]);
    const dropoff = await checklist(tokenFor(app, owner.id));
    expect(step(dropoff.body, 'approval').done).toBe(true);
    expect(step(dropoff.body, 'dropoff')).toMatchObject({ done: false, waiting: false });
    expect(step(dropoff.body, 'dropoff').detail).toContain('Westlands Hub');
  });

  it('shows a live car as done all the way', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    await createLiveCar(owner.id, hub.id);
    const result = await checklist(tokenFor(app, owner.id));
    for (const key of ['car', 'materials', 'review', 'approval', 'dropoff', 'live']) {
      expect(step(result.body, key).done, key).toBe(true);
    }
    expect(step(result.body, 'identity').done).toBe(true);
  });

  it('is only for owners', async () => {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    expect((await checklist(tokenFor(app, renter.id))).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/owner/checklist' })).status).toBe(401);
  });
});

// File: backend/tests/integration/onboarding.test.ts
// END OF FILE