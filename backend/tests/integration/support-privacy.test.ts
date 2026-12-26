// Project: Via Nostra
// File: backend/tests/integration/support-privacy.test.ts
// Purpose: Tests that support messages are part of a person's data export and are erased
//          when their account is deleted, and only when their email is confirmed.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { anonymizeAccount, exportUserData } from '../../src/accounts/data.js';
import { pool } from '../../src/db.js';
import type { User } from '../../src/users/repository.js';
import { createUser, resetData, startTestApp, stopTestApp, testDatabaseConfigured } from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('support messages and privacy', () => {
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

  async function personWithMessage(confirmed: boolean): Promise<User> {
    const person = await createUser({ roles: ['renter'] });
    if (confirmed) {
      await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [person.id]);
    }
    await pool.query(
      `INSERT INTO support_requests (name, email, subject, message)
       VALUES ('Jane', $1, 'Deposit', 'Where is my deposit?')`,
      [person.email],
    );
    return { ...person, roles: ['renter'], emailVerifiedAt: confirmed ? new Date() : null } as User;
  }

  const remaining = async () => (await pool.query('SELECT 1 FROM support_requests')).rowCount;

  it('exports and erases the messages of a confirmed address', async () => {
    const person = await personWithMessage(true);
    expect((await exportUserData(person)).supportMessages).toHaveLength(1);
    await anonymizeAccount(person.id);
    expect(await remaining()).toBe(0);
  });

  it('leaves them alone when the address was never confirmed', async () => {
    const person = await personWithMessage(false);
    expect((await exportUserData(person)).supportMessages).toHaveLength(0);
    await anonymizeAccount(person.id);
    expect(await remaining()).toBe(1);
  });
});

// File: backend/tests/integration/support-privacy.test.ts
// END OF FILE