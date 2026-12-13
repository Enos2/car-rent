// Project: Via Nostra
// File: backend/tests/integration/calendar.test.ts
// Purpose: Tests adding a booking to a calendar through the real API and a real test
//          database: the renter and the owner can download the file once the booking is
//          paid, nobody else can, an unpaid booking has none, the app's private link opens
//          without a login, a changed or expired link is refused, and each person's file
//          describes the booking from their side.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { signCalendarToken } from '../../src/calendar/token.js';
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

describe.skipIf(!testDatabaseConfigured)('calendar files', () => {
  let app: FastifyInstance;
  let sequence = 0;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function setup(pay = true) {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    const tokens = {
      renter: tokenFor(app, renter.id),
      owner: tokenFor(app, owner.id),
      stranger: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
    };
    const startDate = addDaysIso(todayIso(), 3);
    const endDate = addDaysIso(startDate, 2);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate, endDate },
    });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    if (pay) {
      expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: tokens.renter })).status).toBe(200);
    }
    return { tokens, bookingId, startDate, endDate };
  }

  function fetchFile(url: string, token?: string) {
    sequence += 1;
    return app.inject({
      method: 'GET',
      url: `/api/v1${url}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      remoteAddress: `10.7.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
  }

  it('gives the renter and the owner a calendar file once the booking is paid', async () => {
    const s = await setup();
    const asRenter = await fetchFile(`/bookings/${s.bookingId}/calendar.ics`, s.tokens.renter);
    expect(asRenter.statusCode).toBe(200);
    expect(String(asRenter.headers['content-type'])).toContain('text/calendar');
    expect(String(asRenter.headers['content-disposition'])).toContain('.ics');
    const lines = asRenter.body.split('\r\n');
    expect(lines).toContain(`DTSTART;VALUE=DATE:${s.startDate.replace(/-/g, '')}`);
    expect(lines).toContain(`DTEND;VALUE=DATE:${addDaysIso(s.endDate, 1).replace(/-/g, '')}`);
    expect(lines.find((line) => line.startsWith('SUMMARY:'))).toBe('SUMMARY:Via Nostra rental: Test Car');
    expect(asRenter.body).toContain('Bring your ID');

    const asOwner = await fetchFile(`/bookings/${s.bookingId}/calendar.ics`, s.tokens.owner);
    expect(asOwner.statusCode).toBe(200);
    expect(asOwner.body).toContain('SUMMARY:Your Test Car is rented');
    expect(asOwner.body).not.toContain('Bring your ID');
  });

  it('keeps everyone else out, and has no file for a booking that is not paid', async () => {
    const paid = await setup();
    expect((await fetchFile(`/bookings/${paid.bookingId}/calendar.ics`, paid.tokens.stranger)).statusCode).toBe(404);
    expect((await fetchFile(`/bookings/${paid.bookingId}/calendar.ics`)).statusCode).toBe(401);

    const unpaid = await setup(false);
    expect((await fetchFile(`/bookings/${unpaid.bookingId}/calendar.ics`, unpaid.tokens.renter)).statusCode).toBe(409);
    expect((await api(app, { method: 'POST', url: `/bookings/${unpaid.bookingId}/calendar-link`, token: unpaid.tokens.renter })).status).toBe(409);
  });

  it('gives the app a private link that opens without a login', async () => {
    const s = await setup();
    const link = await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/calendar-link`, token: s.tokens.renter });
    expect(link.status).toBe(200);
    expect(link.body.path).toMatch(/^\/calendar-files\/.+\..+$/);

    const opened = await fetchFile(link.body.path);
    expect(opened.statusCode).toBe(200);
    expect(opened.body).toContain('BEGIN:VCALENDAR');
    expect(opened.body).toContain('SUMMARY:Via Nostra rental: Test Car');

    expect((await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/calendar-link`, token: s.tokens.stranger })).status).toBe(404);
  });

  it('refuses a link that was changed, is not a link, or has expired', async () => {
    const s = await setup();
    const link = await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/calendar-link`, token: s.tokens.renter });
    const token = String(link.body.path).replace('/calendar-files/', '');

    const [payload, signature] = token.split('.');
    const forged = `${Buffer.from(JSON.stringify({ b: s.bookingId, r: 'owner', e: Date.now() + 60_000 })).toString('base64url')}.${signature}`;
    expect((await fetchFile(`/calendar-files/${forged}`)).statusCode).toBe(404);
    expect((await fetchFile(`/calendar-files/${payload}.AAAA`)).statusCode).toBe(404);
    expect((await fetchFile('/calendar-files/not-a-real-link-at-all')).statusCode).toBe(404);

    const expired = signCalendarToken(s.bookingId, 'renter', -1000);
    expect((await fetchFile(`/calendar-files/${expired}`)).statusCode).toBe(404);
    const fresh = signCalendarToken(s.bookingId, 'renter');
    expect((await fetchFile(`/calendar-files/${fresh}`)).statusCode).toBe(200);
  });

  it('stops working when the booking is cancelled', async () => {
    const s = await setup();
    const link = await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/calendar-link`, token: s.tokens.renter });
    await api(app, { method: 'POST', url: `/bookings/${s.bookingId}/cancel`, token: s.tokens.owner, body: { reason: 'The car needs repairs' } });
    expect((await fetchFile(link.body.path)).statusCode).toBe(404);
    expect((await fetchFile(`/bookings/${s.bookingId}/calendar.ics`, s.tokens.renter)).statusCode).toBe(409);
  });
});

// File: backend/tests/integration/calendar.test.ts
// END OF FILE