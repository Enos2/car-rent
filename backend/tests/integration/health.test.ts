// Project: Via Nostra
// File: backend/tests/integration/health.test.ts
// Purpose: Tests the health and readiness addresses against a real test database: the
//          server reports itself healthy and ready, needs no login for these checks,
//          and never gives away any settings or secrets.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, startTestApp, stopTestApp, testDatabaseConfigured } from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('health and readiness', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  it('says it is healthy without needing a login', async () => {
    const result = await api(app, { method: 'GET', url: '/health' });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe('ok');
    expect(result.body.database).toBe('up');
  });

  it('says it is ready once every database change is applied', async () => {
    const result = await api(app, { method: 'GET', url: '/ready' });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      ready: true,
      database: 'up',
      migrations: 'up_to_date',
      pendingMigrations: 0,
    });
  });

  it('never gives away settings, secrets or the database address', async () => {
    for (const url of ['/health', '/ready']) {
      const text = JSON.stringify((await api(app, { method: 'GET', url })).body).toLowerCase();
      for (const secret of ['postgres', 'secret', 'password', 'jwt', 'token']) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

// File: backend/tests/integration/health.test.ts
// END OF FILE