// Project: Via Nostra
// File: backend/tests/unit/session-schemas.test.ts
// Purpose: Tests the device information a phone sends when it logs in, without a
//          database: the allowed platforms, the name rules, and that sign-up and login
//          accept it but nothing else is let in.

import { describe, expect, it } from 'vitest';
import { deviceSchema, loginSchema, registerSchema } from '../../src/auth/schemas.js';

const PHONE = { name: 'Via Nostra app on Android', platform: 'android' };

describe('deviceSchema', () => {
  it('accepts a named phone on a known platform', () => {
    expect(deviceSchema.safeParse(PHONE).success).toBe(true);
    for (const platform of ['ios', 'android', 'web', 'other']) {
      expect(deviceSchema.safeParse({ name: 'x', platform }).success).toBe(true);
    }
  });

  it('refuses an empty or very long name, an unknown platform and extra fields', () => {
    expect(deviceSchema.safeParse({ name: '', platform: 'ios' }).success).toBe(false);
    expect(deviceSchema.safeParse({ name: 'x'.repeat(81), platform: 'ios' }).success).toBe(false);
    expect(deviceSchema.safeParse({ name: 'x', platform: 'windows-phone' }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...PHONE, extra: true }).success).toBe(false);
  });
});

describe('login and sign-up with a device', () => {
  it('accept an optional device', () => {
    expect(loginSchema.safeParse({ email: 'a@example.com', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@example.com', password: 'x', device: PHONE }).success).toBe(true);
    expect(
      registerSchema.safeParse({
        email: 'a@example.com',
        password: 'Passw0rd123',
        fullName: 'A Person',
        accountType: 'individual',
        roles: ['renter'],
        acceptTerms: true,
        device: PHONE,
      }).success,
    ).toBe(true);
  });

  it('refuse a broken device and unknown fields', () => {
    expect(
      loginSchema.safeParse({ email: 'a@example.com', password: 'x', device: { name: '' } }).success,
    ).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@example.com', password: 'x', admin: true }).success).toBe(false);
  });
});

// File: backend/tests/unit/session-schemas.test.ts
// END OF FILE