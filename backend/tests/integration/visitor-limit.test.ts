// Project: Via Nostra
// File: backend/tests/integration/visitor-limit.test.ts
// Purpose: Tests that website visitors have separate request limits, and that only the
//          website can say who the visitor is.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, stopTestApp, testDatabaseConfigured } from '../helpers/db.js';

const SECRET = 'proxy-secret-for-tests-1234567890';

describe.skipIf(!testDatabaseConfigured)('request limits per visitor', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    process.env.WEB_PROXY_SECRET = SECRET;
    app = await startTestApp();
  });

  afterAll(async () => {
    delete process.env.WEB_PROXY_SECRET;
    await stopTestApp(app);
  });

  const remaining = async (visitor: string, secret = SECRET) => {
    const result = await app.inject({
      url: '/api/v1/health',
      headers: { 'x-via-proxy-secret': secret, 'x-via-visitor-ip': visitor },
    });
    return Number(result.headers['x-ratelimit-remaining']);
  };

  it('counts each visitor separately', async () => {
    const first = await remaining('203.0.113.1');
    expect(await remaining('203.0.113.1')).toBe(first - 1);
    expect(await remaining('203.0.113.2')).toBe(first);
  });

  it('can be switched off for local browser tests', async () => {
    process.env.RATE_LIMITS = 'off';
    try {
      expect(await remaining('203.0.113.5')).toBe(await remaining('203.0.113.5'));
    } finally {
      delete process.env.RATE_LIMITS;
    }
  });

  it('ignores the claimed visitor without the right secret', async () => {
    const first = await remaining('203.0.113.3', 'wrong');
    expect(await remaining('203.0.113.4', 'wrong')).toBe(first - 1);
  });
});

// File: backend/tests/integration/visitor-limit.test.ts
// END OF FILE