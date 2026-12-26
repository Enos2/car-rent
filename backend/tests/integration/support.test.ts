// Project: Via Nostra
// File: backend/tests/integration/support.test.ts
// Purpose: Tests support messages through the real API and a real test database.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import { clearOutbox, getOutbox } from '../../src/mail/mailer.js';
import { createUser, resetData, startTestApp, stopTestApp, testDatabaseConfigured, tokenFor } from '../helpers/db.js';

const MESSAGE = { name: 'Jane Doe', email: 'jane@test.example', subject: 'Deposit', message: 'When do I get my deposit back?' };

describe.skipIf(!testDatabaseConfigured)('support messages', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  beforeEach(async () => {
    await resetData();
    clearOutbox();
  });

  const send = () => app.inject({ method: 'POST', url: '/api/v1/support', payload: MESSAGE });

  async function staff() {
    const person = await createUser({ roles: ['support_agent'] });
    return { authorization: `Bearer ${tokenFor(app, person.id)}` };
  }

  it('stores a message and confirms it by email without repeating it', async () => {
    expect((await send()).statusCode).toBe(201);
    expect(getOutbox()).toHaveLength(1);
    expect(getOutbox()[0]?.text).not.toContain(MESSAGE.message);
  });

  it('limits one email address to 5 messages a day', async () => {
    for (let count = 0; count < 5; count += 1) {
      expect((await send()).statusCode).toBe(201);
    }
    expect((await send()).statusCode).toBe(429);
  });

  it('hides the list from visitors and renters', async () => {
    expect((await app.inject({ url: '/api/v1/admin/support' })).statusCode).toBe(401);
    const renter = await createUser({ roles: ['renter'] });
    const headers = { authorization: `Bearer ${tokenFor(app, renter.id)}` };
    expect((await app.inject({ url: '/api/v1/admin/support', headers })).statusCode).toBe(403);
  });

  it('shows a person only their own messages, and only with a confirmed email', async () => {
    await send();
    const jane = await createUser({ roles: ['renter'] });
    const other = await createUser({ roles: ['renter'] });
    await pool.query('UPDATE users SET email = $2, email_verified_at = NULL WHERE id = $1', [jane.id, MESSAGE.email]);
    await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [other.id]);
    const mine = (id: string) =>
      app.inject({ url: '/api/v1/account/support', headers: { authorization: `Bearer ${tokenFor(app, id)}` } });

    expect((await mine(jane.id)).statusCode).toBe(403);
    await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [jane.id]);
    expect((await mine(jane.id)).json<{ items: unknown[] }>().items).toHaveLength(1);
    expect((await mine(other.id)).json<{ items: unknown[] }>().items).toHaveLength(0);
  });

  it('lets staff answer once, by email', async () => {
    await send();
    const headers = await staff();
    const list = await app.inject({ url: '/api/v1/admin/support', headers });
    const id = list.json<{ items: Array<{ id: string }> }>().items[0]?.id;
    const answer = () =>
      app.inject({ method: 'POST', url: `/api/v1/admin/support/${id}/reply`, headers, payload: { reply: 'Within 3 days.' } });
    clearOutbox();
    expect((await answer()).statusCode).toBe(200);
    expect(getOutbox()[0]?.text).toContain('Within 3 days.');
    expect((await answer()).statusCode).toBe(404);
  });
});

// File: backend/tests/integration/support.test.ts
// END OF FILE