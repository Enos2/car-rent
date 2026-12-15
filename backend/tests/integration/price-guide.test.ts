// Project: Via Nostra
// File: backend/tests/integration/price-guide.test.ts
// Purpose: Tests the owner's price guide through the real API and a real test database: it
//          compares with the same make and model first, then widens (the same make, the
//          same city, all cars) until at least 3 cars match, says how many it compared
//          with and how it widened, gives the cheapest, typical (median) and dearest price,
//          ignores cars that are not live and cars in other currencies, says so plainly
//          when there are few or none, and is only for owners.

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

describe.skipIf(!testDatabaseConfigured)('owner price guide', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // Four Toyota Corollas (4000, 5000, 6000, 8000) and one Mazda Demio (3000), all in USD.
  async function market() {
    await resetData();
    const seller = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const specs: Array<[string, string, number]> = [
      ['Toyota', 'Corolla', 4000],
      ['Toyota', 'Corolla', 5000],
      ['Toyota', 'Corolla', 6000],
      ['Toyota', 'Corolla', 8000],
      ['Mazda', 'Demio', 3000],
    ];
    const cars: string[] = [];
    for (const [make, model, price] of specs) {
      const car = await createLiveCar(seller.id, hub.id);
      await pool.query(`UPDATE cars SET make = $2, model = $3, daily_price_minor = $4 WHERE id = $1`, [car.id, make, model, price]);
      cars.push(car.id);
    }
    return {
      cars,
      hub,
      ownerToken: tokenFor(app, (await createUser({ roles: ['owner'] })).id),
      renterToken: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
  }

  const guide = (token: string | undefined, query: string) =>
    api(app, { method: 'GET', url: `/owner/price-guide?${query}`, ...(token ? { token } : {}) });

  it('compares with the same make and model first, and gives the cheapest, typical and dearest price', async () => {
    const s = await market();
    const result = await guide(s.ownerToken, 'make=toyota&model=COROLLA&currency=USD');
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      currency: 'USD',
      scope: 'same_model',
      count: 4,
      minMinor: 4000,
      medianMinor: 5500,
      maxMinor: 8000,
      suggestedMinor: 5500,
    });
  });

  it('widens step by step until at least 3 cars match', async () => {
    const s = await market();
    // No Prius: the same make instead.
    expect((await guide(s.ownerToken, 'make=Toyota&model=Prius&currency=USD')).body).toMatchObject({ scope: 'same_make', count: 4 });
    // With a city, the same make in that city is tried first.
    expect((await guide(s.ownerToken, 'make=Toyota&model=Prius&city=Test%20City&currency=USD')).body).toMatchObject({
      scope: 'same_make_city',
      count: 4,
    });
    expect((await guide(s.ownerToken, 'make=Toyota&model=Corolla&city=Test%20City&currency=USD')).body).toMatchObject({
      scope: 'same_model_city',
      count: 4,
    });
    // Only one Mazda, so it falls back to the cars in the city.
    expect((await guide(s.ownerToken, 'make=Mazda&model=Demio&city=Test%20City&currency=USD')).body).toMatchObject({
      scope: 'same_city',
      count: 5,
    });
    // A make nobody has, with no city: all cars.
    expect((await guide(s.ownerToken, 'make=Honda&currency=USD')).body).toMatchObject({ scope: 'all', count: 5, minMinor: 3000 });
  });

  it('says so plainly when there are few cars, or none', async () => {
    const s = await market();
    await pool.query(`UPDATE cars SET status = 'paused' WHERE daily_price_minor IN (4000, 5000, 6000)`);
    const few = await guide(s.ownerToken, 'make=Toyota&model=Corolla&currency=USD');
    expect(few.body).toMatchObject({ scope: 'few', count: 2, minMinor: 3000, maxMinor: 8000 });

    const none = await guide(s.ownerToken, 'make=Toyota&currency=KES');
    expect(none.body).toEqual({
      currency: 'KES',
      scope: 'none',
      count: 0,
      minMinor: null,
      medianMinor: null,
      maxMinor: null,
      suggestedMinor: null,
    });
  });

  it('only compares cars that can be rented now, in the same currency', async () => {
    const s = await market();
    await pool.query(`UPDATE cars SET currency = 'KES' WHERE daily_price_minor = 8000`);
    const result = await guide(s.ownerToken, 'make=Toyota&model=Corolla&currency=USD');
    expect(result.body).toMatchObject({ scope: 'same_model', count: 3, minMinor: 4000, maxMinor: 6000, medianMinor: 5000 });
  });

  it('is for owners only, and refuses incomplete questions', async () => {
    const s = await market();
    expect((await guide(s.renterToken, 'make=Toyota&currency=USD')).status).toBe(403);
    expect((await guide(undefined, 'make=Toyota&currency=USD')).status).toBe(401);
    expect((await guide(s.ownerToken, 'currency=USD')).status).toBe(400);
    expect((await guide(s.ownerToken, 'make=Toyota&currency=DOLLARS')).status).toBe(400);
  });
});

// File: backend/tests/integration/price-guide.test.ts
// END OF FILE