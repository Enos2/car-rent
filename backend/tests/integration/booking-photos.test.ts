// Project: Via Nostra
// File: backend/tests/integration/booking-photos.test.ts
// Purpose: Tests condition photos through the real API and a real test database: an
//          assigned hub manager adds photos and both the renter and the owner are told once
//          and can see them, strangers cannot, a manager who is not assigned or who is part
//          of the booking is refused, photos follow the stage of the rental, at most 12 per
//          stage are kept, only the person who added a photo can remove it and not once the
//          rental is completed, and other staff can look at them.

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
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
  tokenFor,
} from '../helpers/db.js';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]);

function multipart(content: Buffer, filename = 'car.jpg', type = 'image/jpeg') {
  const boundary = '----vianostra-test-boundary';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
  );
  return {
    payload: Buffer.concat([head, content, Buffer.from(`\r\n--${boundary}--\r\n`)]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe.skipIf(!testDatabaseConfigured)('booking condition photos', () => {
  let app: FastifyInstance;
  let sequence = 0;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function setup() {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const manager = await createUser({ roles: ['hub_manager'] });
    const colleague = await createUser({ roles: ['hub_manager'] });
    const elsewhere = await createUser({ roles: ['hub_manager'] });
    const hub = await createHub();
    await assignStaff(hub.id, manager.id);
    await assignStaff(hub.id, colleague.id);
    const car = await createLiveCar(owner.id, hub.id);
    const tokens = {
      renter: tokenFor(app, renter.id),
      owner: tokenFor(app, owner.id),
      manager: tokenFor(app, manager.id),
      colleague: tokenFor(app, colleague.id),
      elsewhere: tokenFor(app, elsewhere.id),
      stranger: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
      support: tokenFor(app, (await createUser({ roles: ['support_agent'] })).id),
    };

    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate: todayIso(), endDate: addDaysIso(todayIso(), 1) },
    });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: tokens.renter })).status).toBe(200);
    return { renter, owner, manager, hub, car, tokens, bookingId };
  }
  type Scenario = Awaited<ReturnType<typeof setup>>;

  function send(method: 'GET' | 'POST' | 'DELETE', url: string, token: string, file?: ReturnType<typeof multipart>) {
    sequence += 1;
    return app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { authorization: `Bearer ${token}`, ...(file ? { 'content-type': file.contentType } : {}) },
      ...(file ? { payload: file.payload } : {}),
      remoteAddress: `10.9.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
  }

  const add = (s: Scenario, token: string, stage: string, file = multipart(JPEG)) =>
    send('POST', `/admin/bookings/${s.bookingId}/photos?stage=${stage}`, token, file);

  async function alerts(userId: string, title: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('lets the hub manager add photos, tells both people once, and shows them to both', async () => {
    const s = await setup();
    const first = await add(s, s.tokens.manager, 'handover');
    expect(first.statusCode).toBe(201);
    const photoId = JSON.parse(first.body).photo.id as string;
    expect((await add(s, s.tokens.manager, 'handover')).statusCode).toBe(201);

    const title = 'Photos of the car were added at hand-over';
    expect(await alerts(s.renter.id, title)).toBe(1);
    expect(await alerts(s.owner.id, title)).toBe(1);

    for (const token of [s.tokens.renter, s.tokens.owner]) {
      const list = await send('GET', `/bookings/${s.bookingId}/photos`, token);
      expect(list.statusCode).toBe(200);
      const items = JSON.parse(list.body).items as Array<{ stage: string; mine: boolean }>;
      expect(items).toHaveLength(2);
      expect(items.every((item) => item.stage === 'handover' && item.mine === false)).toBe(true);

      const file = await send('GET', `/bookings/${s.bookingId}/photos/${photoId}`, token);
      expect(file.statusCode).toBe(200);
      expect(String(file.headers['content-type'])).toBe('image/jpeg');
      expect(file.rawPayload.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
    }

    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'booking.photo_added' AND entity_id = $1`, [s.bookingId]);
    expect(audit.rowCount).toBe(2);
  });

  it('keeps strangers and logged-out visitors out', async () => {
    const s = await setup();
    const added = await add(s, s.tokens.manager, 'handover');
    const photoId = JSON.parse(added.body).photo.id as string;
    expect((await send('GET', `/bookings/${s.bookingId}/photos`, s.tokens.stranger)).statusCode).toBe(404);
    expect((await send('GET', `/bookings/${s.bookingId}/photos/${photoId}`, s.tokens.stranger)).statusCode).toBe(404);
    expect((await api(app, { method: 'GET', url: `/bookings/${s.bookingId}/photos` })).status).toBe(401);
    // Ordinary people cannot add photos.
    expect((await add(s, s.tokens.renter, 'handover')).statusCode).toBe(403);
    expect((await add(s, s.tokens.owner, 'handover')).statusCode).toBe(403);
  });

  it('refuses a manager who is not assigned to the hub, or who is part of the booking', async () => {
    const s = await setup();
    expect((await add(s, s.tokens.elsewhere, 'handover')).statusCode).toBe(403);

    const both = await createUser({ roles: ['renter', 'hub_manager'] });
    await assignStaff(s.hub.id, both.id);
    const own = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokenFor(app, both.id),
      body: { carId: s.car.id, startDate: addDaysIso(todayIso(), 3), endDate: addDaysIso(todayIso(), 4) },
    });
    const ownId = own.body.booking.id as string;
    await api(app, { method: 'POST', url: `/bookings/${ownId}/pay`, token: tokenFor(app, both.id) });
    const refused = await send('POST', `/admin/bookings/${ownId}/photos?stage=handover`, tokenFor(app, both.id), multipart(JPEG));
    expect(refused.statusCode).toBe(403);
  });

  it('follows the stage of the rental, and refuses bad stages and files', async () => {
    const s = await setup();
    expect((await add(s, s.tokens.manager, 'return')).statusCode).toBe(409);
    expect((await add(s, s.tokens.manager, 'sideways')).statusCode).toBe(400);
    const text = await add(s, s.tokens.manager, 'handover', multipart(Buffer.from('not a photo'), 'x.txt', 'text/plain'));
    expect(text.statusCode).toBeGreaterThanOrEqual(400);
    expect(text.statusCode).toBeLessThan(500);

    await pool.query(`UPDATE bookings SET status = 'in_progress' WHERE id = $1`, [s.bookingId]);
    expect((await add(s, s.tokens.manager, 'return')).statusCode).toBe(201);
    expect(await alerts(s.renter.id, 'Photos of the car were added at return')).toBe(1);

    await pool.query(`UPDATE bookings SET status = 'cancelled' WHERE id = $1`, [s.bookingId]);
    expect((await add(s, s.tokens.manager, 'handover')).statusCode).toBe(409);
  });

  it('keeps at most 12 photos at each stage', async () => {
    const s = await setup();
    for (let index = 0; index < 12; index += 1) {
      await pool.query(
        `INSERT INTO booking_photos (booking_id, stage, storage_key, mime_type, size_bytes, uploaded_by)
         VALUES ($1, 'handover', $2, 'image/jpeg', 10, $3)`,
        [s.bookingId, `test/${randomUUID()}`, s.manager.id],
      );
    }
    expect((await add(s, s.tokens.manager, 'handover')).statusCode).toBe(409);
    await pool.query(`UPDATE bookings SET status = 'in_progress' WHERE id = $1`, [s.bookingId]);
    expect((await add(s, s.tokens.manager, 'return')).statusCode).toBe(201);
  });

  it('lets only the person who added a photo remove it, and not once the rental is completed', async () => {
    const s = await setup();
    const added = await add(s, s.tokens.manager, 'handover');
    const photoId = JSON.parse(added.body).photo.id as string;

    expect((await send('DELETE', `/admin/bookings/${s.bookingId}/photos/${photoId}`, s.tokens.colleague)).statusCode).toBe(403);
    expect((await send('DELETE', `/admin/bookings/${s.bookingId}/photos/${photoId}`, s.tokens.renter)).statusCode).toBe(403);

    const mine = await send('GET', `/admin/bookings/${s.bookingId}/photos`, s.tokens.manager);
    expect(JSON.parse(mine.body).items[0].mine).toBe(true);

    expect((await send('DELETE', `/admin/bookings/${s.bookingId}/photos/${photoId}`, s.tokens.manager)).statusCode).toBe(204);
    expect(JSON.parse((await send('GET', `/bookings/${s.bookingId}/photos`, s.tokens.renter)).body).items).toHaveLength(0);

    const again = await add(s, s.tokens.manager, 'handover');
    const secondId = JSON.parse(again.body).photo.id as string;
    await pool.query(`UPDATE bookings SET status = 'completed' WHERE id = $1`, [s.bookingId]);
    expect((await send('DELETE', `/admin/bookings/${s.bookingId}/photos/${secondId}`, s.tokens.manager)).statusCode).toBe(409);
  });

  it('lets support staff look at the photos, and nobody else without a staff rank', async () => {
    const s = await setup();
    const added = await add(s, s.tokens.manager, 'handover');
    const photoId = JSON.parse(added.body).photo.id as string;

    expect((await send('GET', `/admin/bookings/${s.bookingId}/photos`, s.tokens.support)).statusCode).toBe(200);
    const file = await send('GET', `/admin/bookings/${s.bookingId}/photos/${photoId}`, s.tokens.support);
    expect(file.statusCode).toBe(200);
    expect(String(file.headers['content-type'])).toBe('image/jpeg');
    expect((await send('GET', `/admin/bookings/${s.bookingId}/photos`, s.tokens.renter)).statusCode).toBe(403);
    expect((await send('GET', `/admin/bookings/${s.bookingId}/photos/${photoId}`, s.tokens.stranger)).statusCode).toBe(403);
  });
});

// File: backend/tests/integration/booking-photos.test.ts
// END OF FILE