// Project: Via Nostra
// File: backend/tests/integration/support-notify.test.ts
// Purpose: Tests that an answer notifies the sender's account only when that account
//          confirmed the email address.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import { createUser, resetData, startTestApp, stopTestApp, testDatabaseConfigured, tokenFor } from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('support answer notifications', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  beforeEach(async () => {
    await resetData();
  });

  async function answer(confirmed: boolean): Promise<number | null> {
    const sender = await createUser({ roles: ['renter'] });
    await pool.query(`UPDATE users SET email_verified_at = ${confirmed ? 'now()' : 'NULL'} WHERE id = $1`, [sender.id]);
    const message = await pool.query<{ id: string }>(
      `INSERT INTO support_requests (name, email, subject, message)
       VALUES ('Jane', $1, 'Deposit', 'Where is my deposit?') RETURNING id`,
      [sender.email],
    );
    const staff = await createUser({ roles: ['support_agent'] });
    const result = await app.inject({
      method: 'POST',
      url: `/api/v1/admin/support/${message.rows[0]?.id}/reply`,
      headers: { authorization: `Bearer ${tokenFor(app, staff.id)}` },
      payload: { reply: 'Within 3 days.' },
    });
    expect(result.statusCode).toBe(200);
    const told = await pool.query(`SELECT 1 FROM notifications WHERE user_id = $1 AND link = '/account/support'`, [sender.id]);
    return told.rowCount;
  }

  it('tells a confirmed account', async () => {
    expect(await answer(true)).toBe(1);
  });

  it('tells nobody when the address was never confirmed', async () => {
    expect(await answer(false)).toBe(0);
  });
});

// File: backend/tests/integration/support-notify.test.ts
// END OF FILE