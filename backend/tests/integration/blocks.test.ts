// Project: Via Nostra
// File: backend/tests/integration/blocks.test.ts
// Purpose: Tests blocked dates through the real API and a real test database: an owner
//          blocks dates and nobody can book across them (but can book right up to and
//          right after), the blocks show in the car's availability and leave the car out
//          of a date search, a block cannot cover a booking or the past, only the car's
//          owner can manage blocks, and removing a block frees the dates.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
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

describe.skipIf(!testDatabaseConfigured)('blocked dates', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  async function setup() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    return {
      car,
      renterToken: tokenFor(app, renter.id),
      ownerToken: tokenFor(app, owner.id),
      strangerToken: tokenFor(app, (await createUser({ roles: ['owner'] })).id),
    };
  }

  const block = (token: string, carId: string, start: string, end: string, note?: string) =>
    api(app, {
      method: 'POST',
      url: `/cars/${carId}/blocks`,
      token,
      body: { startDate: start, endDate: end, ...(note ? { note } : {}) },
    });

  const book = (token: string, carId: string, start: string, end: string) =>
    api(app, { method: 'POST', url: '/bookings', token, body: { carId, startDate: start, endDate: end } });

  it('stops anyone booking across blocked dates, but not right before or right after', async () => {
    const s = await setup();
    const created = await block(s.ownerToken, s.car.id, day(10), day(13), 'Family trip');
    expect(created.status).toBe(201);
    expect(created.body.block).toMatchObject({ startDate: day(10), endDate: day(13), note: 'Family trip' });

    expect((await book(s.renterToken, s.car.id, day(11), day(12))).status).toBe(409);
    expect((await book(s.renterToken, s.car.id, day(9), day(11))).status).toBe(409);
    expect((await book(s.renterToken, s.car.id, day(8), day(10))).status).toBe(201);
    expect((await book(s.renterToken, s.car.id, day(13), day(14))).status).toBe(201);
  });

  it('shows the block in the availability and leaves the car out of a date search', async () => {
    const s = await setup();
    await block(s.ownerToken, s.car.id, day(10), day(13));

    const availability = await api(app, { method: 'GET', url: `/cars/${s.car.id}/availability` });
    expect(availability.body.blocked).toContainEqual({ startDate: day(10), endDate: day(13) });

    const during = await api(app, { method: 'GET', url: `/cars?startDate=${day(10)}&endDate=${day(12)}` });
    expect(during.body.items).toHaveLength(0);
    const after = await api(app, { method: 'GET', url: `/cars?startDate=${day(13)}&endDate=${day(15)}` });
    expect(after.body.items.map((car: { id: string }) => car.id)).toEqual([s.car.id]);
  });

  it('refuses a block over an existing booking, but allows one next to it', async () => {
    const s = await setup();
    expect((await book(s.renterToken, s.car.id, day(5), day(7))).status).toBe(201);

    const over = await block(s.ownerToken, s.car.id, day(6), day(9));
    expect(over.status).toBe(409);
    expect(over.body.message).toContain('booking');
    expect((await block(s.ownerToken, s.car.id, day(7), day(9))).status).toBe(201);
  });

  it('lists the blocks to the owner only, and lets only the owner remove one', async () => {
    const s = await setup();
    const created = await block(s.ownerToken, s.car.id, day(10), day(13));
    const blockId = created.body.block.id as string;

    const list = await api(app, { method: 'GET', url: `/cars/${s.car.id}/blocks`, token: s.ownerToken });
    expect(list.body.items).toHaveLength(1);

    for (const token of [s.strangerToken, s.renterToken]) {
      expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/blocks`, token })).status).toBe(404);
      expect((await block(token, s.car.id, day(20), day(22))).status).toBe(404);
      expect((await api(app, { method: 'DELETE', url: `/cars/${s.car.id}/blocks/${blockId}`, token })).status).toBe(404);
    }
    expect((await api(app, { method: 'GET', url: `/cars/${s.car.id}/blocks` })).status).toBe(401);

    expect((await api(app, { method: 'DELETE', url: `/cars/${s.car.id}/blocks/${blockId}`, token: s.ownerToken })).status).toBe(200);
    expect((await book(s.renterToken, s.car.id, day(11), day(12))).status).toBe(201);
  });

  it('refuses blocks in the past, backwards, or longer than a year', async () => {
    const s = await setup();
    expect((await block(s.ownerToken, s.car.id, day(-3), day(2))).status).toBe(400);
    expect((await block(s.ownerToken, s.car.id, day(10), day(10))).status).toBe(400);
    expect((await block(s.ownerToken, s.car.id, day(12), day(10))).status).toBe(400);
    expect((await block(s.ownerToken, s.car.id, day(10), day(500))).status).toBe(400);
  });
});

// File: backend/tests/integration/blocks.test.ts
// END OF FILE