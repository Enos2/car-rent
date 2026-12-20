// Project: Via Nostra
// File: backend/tests/integration/hub-directory.test.ts
// Purpose: Tests the public hub directory through the real API and a real test database: only
//          active hubs are listed, each with its details and how many cars can be rented there
//          (not paused cars, not cars of owners who are not verified), the map link uses the
//          coordinates when there are any and the address otherwise, the list can be narrowed
//          to one city whatever the capital letters, it needs no login, and it shows nothing
//          about staff.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('hub directory', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // Westlands (with coordinates and two cars that can be rented), Kisumu (no coordinates,
  // no cars) and a closed hub.
  async function setup() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const staff = await createUser({ roles: ['hub_manager'] });
    const westlands = await createHub();
    await pool.query(
      `UPDATE hubs SET name = 'Westlands Hub', city = 'Nairobi', country_code = 'KE', address = 'Waiyaki Way',
              latitude = -1.2864, longitude = 36.8172, opening_hours = '08:00-18:00',
              contact_phone = '+254700000001' WHERE id = $1`,
      [westlands.id],
    );
    await assignStaff(westlands.id, staff.id);
    const kisumu = await pool.query<{ id: string }>(
      `INSERT INTO hubs (name, city, country_code, address) VALUES ('Kisumu Hub', 'Kisumu', 'KE', 'Oginga Odinga St')
       RETURNING id`,
    );
    const closed = await pool.query<{ id: string }>(
      `INSERT INTO hubs (name, city, country_code, address, is_active) VALUES ('Closed Hub', 'Mombasa', 'KE', 'Nyali Rd', false)
       RETURNING id`,
    );
    const live1 = await createLiveCar(owner.id, westlands.id);
    const live2 = await createLiveCar(owner.id, westlands.id);
    const paused = await createLiveCar(owner.id, westlands.id);
    await pool.query(`UPDATE cars SET status = 'paused' WHERE id = $1`, [paused.id]);
    const stranger = await createUser({ roles: ['owner'] });
    const hidden = await createLiveCar(stranger.id, westlands.id);
    await pool.query(`UPDATE users SET verification_status = 'unverified' WHERE id = $1`, [stranger.id]);
    return { westlands, kisumuId: kisumu.rows[0]?.id, closedId: closed.rows[0]?.id, cars: [live1, live2, paused, hidden], staff };
  }

  const directory = (query = '') => api(app, { method: 'GET', url: `/hubs/directory${query}` });

  it('lists the active hubs with their details and how many cars can be rented there', async () => {
    const s = await setup();
    const result = await directory();
    expect(result.status).toBe(200);
    const items = result.body.items as Array<{ id: string; name: string; liveCars: number }>;
    expect(items.map((hub) => hub.name)).toEqual(['Kisumu Hub', 'Westlands Hub']);
    expect(items.find((hub) => hub.id === s.closedId)).toBeUndefined();

    const westlands = items.find((hub) => hub.id === s.westlands.id);
    expect(westlands).toMatchObject({
      name: 'Westlands Hub',
      city: 'Nairobi',
      countryCode: 'KE',
      address: 'Waiyaki Way',
      openingHours: '08:00-18:00',
      contactPhone: '+254700000001',
      latitude: -1.2864,
      longitude: 36.8172,
      liveCars: 2,
    });
    expect(items.find((hub) => hub.id === s.kisumuId)).toMatchObject({ liveCars: 0, openingHours: null, contactPhone: null, latitude: null });
  });

  it('opens the hub in Google Maps, by coordinates when there are any and by address otherwise', async () => {
    const s = await setup();
    const items = (await directory()).body.items as Array<{ id: string; mapUrl: string }>;
    expect(items.find((hub) => hub.id === s.westlands.id)?.mapUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=-1.2864%2C36.8172',
    );
    expect(items.find((hub) => hub.id === s.kisumuId)?.mapUrl).toBe(
      'https://www.google.com/maps/search/?api=1&query=Kisumu%20Hub%2C%20Oginga%20Odinga%20St%2C%20Kisumu',
    );
  });

  it('can be narrowed to one city, whatever the capital letters', async () => {
    await setup();
    expect(((await directory('?city=nairobi')).body.items as unknown[]).length).toBe(1);
    expect(((await directory('?city=KISUMU')).body.items as unknown[]).length).toBe(1);
    expect(((await directory('?city=Mombasa')).body.items as unknown[]).length).toBe(0);
    expect((await directory('?city=')).status).toBe(400);
  });

  it('shows nothing about staff', async () => {
    const s = await setup();
    const text = JSON.stringify((await directory()).body);
    expect(text).not.toContain(s.staff.id);
    expect(text).not.toContain('@');
    expect(text).not.toContain('staff');
  });
});

// File: backend/tests/integration/hub-directory.test.ts
// END OF FILE