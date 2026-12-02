// Project: Via Nostra
// File: backend/vitest.config.ts
// Purpose: Settings for the automated tests. It gives the tests safe fake settings and
//          points the database tests at TEST_DATABASE_URL (kept in backend/.env), never
//          at the real database.

import dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

// Reads backend/.env so TEST_DATABASE_URL can live there (the file is never committed).
dotenv.config({ quiet: true });

const env = process.env;
const testDatabaseUrl = env.TEST_DATABASE_URL ?? '';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The database tests share one database, so test files run one after another.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      PORT: '3999',
      CORS_ORIGIN: 'http://localhost:3000',
      APP_URL: 'http://localhost:3000',
      DATABASE_URL: testDatabaseUrl || 'postgresql://unused:unused@127.0.0.1:5432/unused',
      DATABASE_SSL: env.TEST_DATABASE_SSL ?? 'true',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123456',
      JWT_EXPIRES_IN_SECONDS: '3600',
      UPLOAD_DIR: '.test-uploads',
      MAX_UPLOAD_MB: '5',
      STORAGE_DRIVER: 'local',
      MAIL_DRIVER: 'console',
      STAFF_MFA: 'optional',
      MFA_ENCRYPTION_KEY: '',
      PAYMENT_PROVIDER: 'test',
      PAYMENT_WEBHOOK_SECRET: 'test-webhook-secret-test-webhook-secret-1234',
      PAYMENT_PENDING_MINUTES: '15',
      ALLOW_TEST_PAYMENTS: 'false',
      COMMISSION_BPS_INDIVIDUAL: '2000',
      COMMISSION_BPS_COMPANY: '1500',
      BOOKING_HOLD_MINUTES: '30',
      TEST_DB_CONFIGURED: testDatabaseUrl ? 'yes' : '',
      TEST_MAIN_DATABASE_URL: env.DATABASE_URL ?? '',
    },
  },
});

// File: backend/vitest.config.ts
// END OF FILE