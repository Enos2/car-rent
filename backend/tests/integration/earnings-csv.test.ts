// Project: Via Nostra
// File: backend/tests/integration/earnings-csv.test.ts
// Purpose: Tests the owner's earnings CSV through the real API and a real test database: a finished
//          rental is one line with what the owner earned, only the owner's own earnings are there,
//          the year and the currency narrow it, a year with nothing gives only the header, text in
//          a car's name cannot run as a spreadsheet formula, it is a download that spreadsheets
//          read correctly, and only owners can ask for it.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { nairobiToday } from '../../src/late/fees.js';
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

describe.skipIf(!testDatabaseConfigured)('earnings CSV', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const HEADER = 'Date,Booking,Car,Plate,Status,Amount earned,Currency';

  async function setup() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const other = await createUser({ roles: ['owner'] });
    const renter = await createUser({ roles: ['renter'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    const car = await createLiveCar(owner.id, hub.id);
    const otherCar = await createLiveCar(other.id, hub.id);
    return {
      owner,
      other,
      car,
      otherCar,
      tokens: {
        owner: tokenFor(app, owner.id),
        other: tokenFor(app, other.id),
        renter: tokenFor(app, renter.id),
        manager: tokenFor(app, manager.id),
      },
    };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  // A 1-day rental that goes all the way to the car being returned: the owner earns 40.00.
  async function finishRental(s: Setup, carId: string): Promise<string> {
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

  const csv = (token: string | undefined, query = '') =>
    app.inject({
      method: 'GET',
      url: `/api/v1/owner/earnings.csv${query}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  const lines = (body: string): string[] => body.slice(1).split('\r\n').filter((line) => line.length > 0);

  it('gives one line for a finished rental with what the owner earned, as a download spreadsheets read correctly', async () => {
    const s = await setup();
    const bookingId = await finishRental(s, s.car.id);
    const result = await csv(s.tokens.owner);
    expect(result.statusCode).toBe(200);
    expect(String(result.headers['content-type'])).toContain('text/csv');
    expect(String(result.headers['content-disposition'])).toContain('attachment');
    expect(String(result.headers['content-disposition'])).toContain(`via-nostra-earnings-${nairobiToday().slice(0, 4)}.csv`);
    expect(result.body.charCodeAt(0)).toBe(0xfeff);

    const rows = lines(result.body);
    expect(rows[0]).toBe(HEADER);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContain(bookingId.slice(0, 8));
    expect(rows[1]).toContain(',Completed,40,USD');
    expect(rows[1]?.startsWith(nairobiToday().slice(0, 4))).toBe(true);
  });

  it('has only the owner\'s own earnings', async () => {
    const s = await setup();
    await finishRental(s, s.car.id);
    await finishRental(s, s.otherCar.id);
    expect(lines((await csv(s.tokens.owner)).body)).toHaveLength(2);
    expect(lines((await csv(s.tokens.other)).body)).toHaveLength(2);
    const mine = lines((await csv(s.tokens.owner)).body)[1] ?? '';
    const theirs = lines((await csv(s.tokens.other)).body)[1] ?? '';
    expect(mine).not.toBe(theirs);
  });

  it('can be narrowed to a year and a currency, and a year with nothing gives only the header', async () => {
    const s = await setup();
    await finishRental(s, s.car.id);
    const year = nairobiToday().slice(0, 4);
    expect(lines((await csv(s.tokens.owner, `?year=${year}`)).body)).toHaveLength(2);
    expect(lines((await csv(s.tokens.owner, '?year=2021')).body)).toEqual([HEADER]);
    expect(lines((await csv(s.tokens.owner, '?currency=usd')).body)).toHaveLength(2);
    expect(lines((await csv(s.tokens.owner, '?currency=KES')).body)).toEqual([HEADER]);
  });

  it('cannot be turned into a spreadsheet formula by a car\'s name', async () => {
    const s = await setup();
    await pool.query(`UPDATE cars SET make = '=HYPERLINK("x")' WHERE id = $1`, [s.car.id]);
    await finishRental(s, s.car.id);
    const result = await csv(s.tokens.owner);
    expect(result.body).toContain('"\'=HYPERLINK(""x"")');
    expect(lines(result.body).some((line) => line.includes(',=HYPERLINK'))).toBe(false);
  });

  it('is for owners only, and refuses a year or a currency that makes no sense', async () => {
    const s = await setup();
    expect((await csv(s.tokens.renter)).statusCode).toBe(403);
    expect((await csv(undefined)).statusCode).toBe(401);
    expect((await csv(s.tokens.owner, '?year=1900')).statusCode).toBe(400);
    expect((await csv(s.tokens.owner, '?year=next')).statusCode).toBe(400);
    expect((await csv(s.tokens.owner, '?currency=DOLLARS')).statusCode).toBe(400);
  });
});

// File: backend/tests/integration/earnings-csv.test.ts
// END OF FILE