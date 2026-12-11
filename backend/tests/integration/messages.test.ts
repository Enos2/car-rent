// Project: Via Nostra
// File: backend/tests/integration/messages.test.ts
// Purpose: Tests the conversation on a booking through the real API and a real test
//          database: the renter and the owner can write once it is paid, the other person
//          is told once for a burst of messages, strangers see nothing, messages are not
//          possible before payment or after the booking ended or 14 days after the
//          return, bad messages are refused, and support staff can read (and it is
//          recorded) while ordinary people cannot.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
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

describe.skipIf(!testDatabaseConfigured)('booking conversation', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function scenario(pay = true) {
    await resetData();
    const renter = await createUser({ roles: ['renter'] });
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    const tokens = {
      renter: tokenFor(app, renter.id),
      owner: tokenFor(app, owner.id),
      stranger: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
      admin: tokenFor(app, (await createUser({ roles: ['super_admin'] })).id),
    };
    const startDate = addDaysIso(todayIso(), 3);
    const created = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: tokens.renter,
      body: { carId: car.id, startDate, endDate: addDaysIso(startDate, 1) },
    });
    expect(created.status).toBe(201);
    const bookingId = created.body.booking.id as string;
    if (pay) {
      expect((await api(app, { method: 'POST', url: `/bookings/${bookingId}/pay`, token: tokens.renter })).status).toBe(200);
    }
    return { renter, owner, tokens, bookingId };
  }

  const send = (token: string, bookingId: string, body: unknown) =>
    api(app, { method: 'POST', url: `/bookings/${bookingId}/messages`, token, body: { body } });
  const read = (token: string | undefined, bookingId: string) =>
    api(app, { method: 'GET', url: `/bookings/${bookingId}/messages`, ...(token ? { token } : {}) });

  async function alerts(userId: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND kind = 'message'`,
      [userId],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('lets the renter and the owner write, and shows each their own side', async () => {
    const s = await scenario();
    expect((await send(s.tokens.renter, s.bookingId, 'Hello, I will arrive at 9am')).status).toBe(201);
    expect((await send(s.tokens.owner, s.bookingId, 'Great, the hub opens at 8')).status).toBe(201);

    const asRenter = await read(s.tokens.renter, s.bookingId);
    expect(asRenter.status).toBe(200);
    expect(asRenter.body.canSend).toBe(true);
    expect(asRenter.body.messages.map((message: { body: string }) => message.body)).toEqual([
      'Hello, I will arrive at 9am',
      'Great, the hub opens at 8',
    ]);
    expect(asRenter.body.messages.map((message: { mine: boolean }) => message.mine)).toEqual([true, false]);
    expect(asRenter.body.messages.map((message: { senderRole: string }) => message.senderRole)).toEqual(['renter', 'owner']);
    expect(JSON.stringify(asRenter.body)).not.toContain(s.owner.id);

    const asOwner = await read(s.tokens.owner, s.bookingId);
    expect(asOwner.body.messages.map((message: { mine: boolean }) => message.mine)).toEqual([false, true]);
  });

  it('tells the other person once for a burst of messages', async () => {
    const s = await scenario();
    await send(s.tokens.renter, s.bookingId, 'One');
    await send(s.tokens.renter, s.bookingId, 'Two');
    await send(s.tokens.renter, s.bookingId, 'Three');
    expect(await alerts(s.owner.id)).toBe(1);
    expect(await alerts(s.renter.id)).toBe(0);

    await send(s.tokens.owner, s.bookingId, 'Reply');
    expect(await alerts(s.renter.id)).toBe(1);

    const note = await pool.query<{ title: string; link: string }>(
      `SELECT title, link FROM notifications WHERE user_id = $1 AND kind = 'message'`,
      [s.owner.id],
    );
    expect(note.rows[0]?.title).toMatch(/^New message from /);
    expect(note.rows[0]?.link).toBe(`/bookings/${s.bookingId}/messages`);
  });

  it('keeps strangers and logged-out visitors out', async () => {
    const s = await scenario();
    await send(s.tokens.renter, s.bookingId, 'Private');
    expect((await read(s.tokens.stranger, s.bookingId)).status).toBe(404);
    expect((await send(s.tokens.stranger, s.bookingId, 'Hi')).status).toBe(404);
    expect((await read(undefined, s.bookingId)).status).toBe(401);
  });

  it('is closed before payment, after cancelling, and 14 days after the return', async () => {
    const unpaid = await scenario(false);
    const early = await send(unpaid.tokens.renter, unpaid.bookingId, 'Hi');
    expect(early.status).toBe(409);
    expect(early.body.message).toContain('once the booking is paid');
    const unpaidView = await read(unpaid.tokens.renter, unpaid.bookingId);
    expect(unpaidView.body).toMatchObject({ canSend: false, messages: [] });

    const cancelled = await scenario();
    await api(app, {
      method: 'POST',
      url: `/bookings/${cancelled.bookingId}/cancel`,
      token: cancelled.tokens.owner,
      body: { reason: 'The car needs repairs' },
    });
    expect((await send(cancelled.tokens.renter, cancelled.bookingId, 'Hi')).status).toBe(409);

    const done = await scenario();
    await pool.query(`UPDATE bookings SET status = 'completed', returned_at = now() WHERE id = $1`, [done.bookingId]);
    expect((await send(done.tokens.renter, done.bookingId, 'Thanks')).status).toBe(201);
    await pool.query(`UPDATE bookings SET returned_at = now() - interval '20 days' WHERE id = $1`, [done.bookingId]);
    const late = await send(done.tokens.renter, done.bookingId, 'Too late');
    expect(late.status).toBe(409);
    expect((await read(done.tokens.renter, done.bookingId)).body.messages).toHaveLength(1);
  });

  it('refuses empty and very long messages', async () => {
    const s = await scenario();
    expect((await send(s.tokens.renter, s.bookingId, '')).status).toBe(400);
    expect((await send(s.tokens.renter, s.bookingId, '   ')).status).toBe(400);
    expect((await send(s.tokens.renter, s.bookingId, 'x'.repeat(1001))).status).toBe(400);
    expect((await send(s.tokens.renter, s.bookingId, 'x'.repeat(1000))).status).toBe(201);
  });

  it('lets support staff read a conversation, records it, and keeps ordinary people out of that address', async () => {
    const s = await scenario();
    await send(s.tokens.renter, s.bookingId, 'Something is wrong with the car');

    const asStaff = await api(app, { method: 'GET', url: `/admin/bookings/${s.bookingId}/messages`, token: s.tokens.admin });
    expect(asStaff.status).toBe(200);
    expect(asStaff.body.messages).toHaveLength(1);
    expect(asStaff.body.messages[0].mine).toBe(false);

    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'booking.messages_viewed' AND entity_id = $1`, [s.bookingId]);
    expect(audit.rowCount).toBe(1);

    expect((await api(app, { method: 'GET', url: `/admin/bookings/${s.bookingId}/messages`, token: s.tokens.renter })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: `/admin/bookings/${s.bookingId}/messages` })).status).toBe(401);
  });
});

// File: backend/tests/integration/messages.test.ts
// END OF FILE