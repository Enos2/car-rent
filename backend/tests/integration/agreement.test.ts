// Project: Via Nostra
// File: backend/tests/integration/agreement.test.ts
// Purpose: Tests accepting the rental agreement: only the renter of a paid booking can, only
//          once and only the current wording; the owner and staff can see it, others cannot.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGREEMENT_VERSION } from '../../src/bookings/agreement.js';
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

describe.skipIf(!testDatabaseConfigured)('accepting the rental agreement', () => {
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
    const stranger = await createUser({ roles: ['renter'] });
    const staff = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    const tokens = {
      owner: tokenFor(app, owner.id),
      renter: tokenFor(app, renter.id),
      stranger: tokenFor(app, stranger.id),
      staff: tokenFor(app, staff.id),
    };
    const booked = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: addDaysIso(todayIso(), 3), endDate: addDaysIso(todayIso(), 4) },
    });
    return { id: booked.body.booking.id as string, tokens };
  }

  const accept = (id: string, token: string, version: string = AGREEMENT_VERSION) =>
    api(app, { method: 'POST', url: `/bookings/${id}/agreement/accept`, token, body: { version } });
  const see = (id: string, token: string) => api(app, { method: 'GET', url: `/bookings/${id}/agreement`, token });
  const pay = (id: string, token: string) => api(app, { method: 'POST', url: `/bookings/${id}/pay`, token });

  it('lets only the renter accept, once, after paying', async () => {
    const { id, tokens } = await setup();
    expect((await accept(id, tokens.renter)).status).toBe(409);
    expect((await pay(id, tokens.renter)).status).toBe(200);

    for (const other of [tokens.owner, tokens.stranger, tokens.staff]) {
      expect((await accept(id, other)).status).toBe(409);
    }
    expect((await accept(id, tokens.renter, '2000-01-01')).status).toBe(400);
    expect((await accept(id, tokens.renter)).status).toBe(200);

    const first = (await see(id, tokens.renter)).body.acceptedAt as string;
    expect(first).toBeTruthy();
    expect((await accept(id, tokens.renter)).status).toBe(409);
    expect((await see(id, tokens.renter)).body.acceptedAt).toBe(first);
  });

  it('shows it to the renter, the owner and staff, and to nobody else', async () => {
    const { id, tokens } = await setup();
    for (const allowed of [tokens.renter, tokens.owner, tokens.staff]) {
      expect((await see(id, allowed)).status).toBe(200);
    }
    expect((await see(id, tokens.stranger)).status).toBe(404);
    expect((await api(app, { method: 'GET', url: `/bookings/${id}/agreement` })).status).toBe(401);
  });
});

// File: backend/tests/integration/agreement.test.ts
// END OF FILE