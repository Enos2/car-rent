// Project: Via Nostra
// File: backend/tests/integration/support-retention.test.ts
// Purpose: Tests that only support messages resolved more than a year ago are erased.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import { purgeOldSupportMessages } from '../../src/support/retention.js';
import { resetData, startTestApp, stopTestApp, testDatabaseConfigured } from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('support message clean-up', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
    await resetData();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  it('erases old resolved messages and keeps recent and unanswered ones', async () => {
    await pool.query(
      `INSERT INTO support_requests (name, email, subject, message, resolved_at, created_at) VALUES
         ('A', 'a@test.example', 'old', 'old message', now() - interval '400 days', now() - interval '401 days'),
         ('B', 'b@test.example', 'recent', 'recent message', now() - interval '10 days', now() - interval '400 days'),
         ('C', 'c@test.example', 'open', 'open message', NULL, now() - interval '400 days')`,
    );
    expect(await purgeOldSupportMessages()).toBe(1);
    const left = await pool.query<{ subject: string }>('SELECT subject FROM support_requests ORDER BY subject');
    expect(left.rows.map((row) => row.subject)).toEqual(['open', 'recent']);
  });
});

// File: backend/tests/integration/support-retention.test.ts
// END OF FILE