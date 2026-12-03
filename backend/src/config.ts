// Project: Via Nostra
// File: backend/src/config.ts
// Purpose: Reads the settings from the .env file, checks that they are valid and
//          shares them with the rest of the API. A wrong or missing setting stops
//          the server at startup with a clear message. In production it also refuses
//          unsafe settings such as the example secret or a fake payment provider.

import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default(''),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
  APP_URL: z.url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1, 'is required'),
  DATABASE_SSL: z.enum(['true', 'false']).default('true'),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().min(60).default(3600),
  SESSION_DAYS: z.coerce.number().int().min(1).max(365).default(60),
  UPLOAD_DIR: z.string().min(1).default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(20).default(5),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().default(''),
  S3_ENDPOINT: z.string().default(''),
  S3_REGION: z.string().default('auto'),
  S3_ACCESS_KEY_ID: z.string().default(''),
  S3_SECRET_ACCESS_KEY: z.string().default(''),
  MAIL_DRIVER: z.enum(['console', 'smtp']).default('console'),
  MAIL_FROM: z.string().min(3).default('Via Nostra <no-reply@localhost>'),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  PAYMENT_PROVIDER: z.enum(['test', 'test_async']).default('test'),
  PAYMENT_WEBHOOK_SECRET: z.string().default(''),
  PAYMENT_PENDING_MINUTES: z.coerce.number().int().min(5).max(120).default(15),
  ALLOW_TEST_PAYMENTS: z.enum(['true', 'false']).default('false'),
  COMMISSION_BPS_INDIVIDUAL: z.coerce.number().int().min(0).max(5000).default(2000),
  COMMISSION_BPS_COMPANY: z.coerce.number().int().min(0).max(5000).default(1500),
  BOOKING_HOLD_MINUTES: z.coerce.number().int().min(5).max(240).default(30),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid or missing settings in backend/.env:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

const env = parsed.data;
const isProduction = env.NODE_ENV === 'production';
const usesTestPayments = env.PAYMENT_PROVIDER.startsWith('test');

const problems: string[] = [];

if (env.STORAGE_DRIVER === 's3') {
  const required: Array<[string, string]> = [
    ['S3_BUCKET', env.S3_BUCKET],
    ['S3_ENDPOINT', env.S3_ENDPOINT],
    ['S3_ACCESS_KEY_ID', env.S3_ACCESS_KEY_ID],
    ['S3_SECRET_ACCESS_KEY', env.S3_SECRET_ACCESS_KEY],
  ];
  for (const [name, value] of required) {
    if (!value) {
      problems.push(`${name} is required when STORAGE_DRIVER=s3`);
    }
  }
}

if (env.MAIL_DRIVER === 'smtp' && !env.SMTP_HOST) {
  problems.push('SMTP_HOST is required when MAIL_DRIVER=smtp');
}

if (env.PAYMENT_PROVIDER !== 'test' && env.PAYMENT_WEBHOOK_SECRET.length < 32) {
  problems.push(
    'PAYMENT_WEBHOOK_SECRET (at least 32 characters) is required for this PAYMENT_PROVIDER. It signs the messages the payment provider sends us',
  );
}

if (isProduction) {
  if (env.JWT_SECRET.startsWith('change-me')) {
    problems.push('JWT_SECRET must be a real random secret, not the example value');
  }
  if (usesTestPayments && env.ALLOW_TEST_PAYMENTS !== 'true') {
    problems.push(
      'A test PAYMENT_PROVIDER is not allowed in production. For a demo or staging site only, set ALLOW_TEST_PAYMENTS=true',
    );
  }
}

if (problems.length > 0) {
  console.error('Unsafe or incomplete settings:');
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}

if (isProduction && usesTestPayments) {
  console.warn('WARNING: test payments are switched on. No real money moves. Never use this with real customers.');
}
if (isProduction && env.STORAGE_DRIVER === 'local') {
  console.warn('WARNING: files are stored on local disk and are lost when the server is redeployed. Use STORAGE_DRIVER=s3.');
}
if (isProduction && env.MAIL_DRIVER === 'console') {
  console.warn('WARNING: emails are only printed, not sent. Nobody can confirm their email or reset a password. Use MAIL_DRIVER=smtp.');
}

export const config = {
  nodeEnv: env.NODE_ENV,
  isProduction,
  port: env.PORT,
  // In development the API only listens on this computer. Set HOST=0.0.0.0 in .env to let
  // a phone on the same Wi-Fi reach it.
  host: env.HOST || (isProduction ? '0.0.0.0' : '127.0.0.1'),
  corsOrigins: env.CORS_ORIGIN.split(',').map((origin) => origin.trim()),
  appUrl: env.APP_URL.replace(/\/+$/, ''),
  databaseUrl: env.DATABASE_URL,
  databaseSsl: env.DATABASE_SSL === 'true',
  jwtSecret: env.JWT_SECRET,
  jwtExpiresInSeconds: env.JWT_EXPIRES_IN_SECONDS,
  sessionDays: env.SESSION_DAYS,
  uploadDir: env.UPLOAD_DIR,
  maxUploadBytes: env.MAX_UPLOAD_MB * 1024 * 1024,
  storageDriver: env.STORAGE_DRIVER,
  s3Bucket: env.S3_BUCKET,
  s3Endpoint: env.S3_ENDPOINT,
  s3Region: env.S3_REGION,
  s3AccessKeyId: env.S3_ACCESS_KEY_ID,
  s3SecretAccessKey: env.S3_SECRET_ACCESS_KEY,
  mailDriver: env.MAIL_DRIVER,
  mailFrom: env.MAIL_FROM,
  smtpHost: env.SMTP_HOST,
  smtpPort: env.SMTP_PORT,
  smtpSecure: env.SMTP_SECURE === 'true',
  smtpUser: env.SMTP_USER,
  smtpPassword: env.SMTP_PASSWORD,
  paymentProvider: env.PAYMENT_PROVIDER,
  paymentWebhookSecret: env.PAYMENT_WEBHOOK_SECRET,
  paymentPendingMinutes: env.PAYMENT_PENDING_MINUTES,
  commissionBpsIndividual: env.COMMISSION_BPS_INDIVIDUAL,
  commissionBpsCompany: env.COMMISSION_BPS_COMPANY,
  bookingHoldMinutes: env.BOOKING_HOLD_MINUTES,
};

// File: backend/src/config.ts
// END OF FILE