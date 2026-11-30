// Project: Via Nostra
// File: backend/tests/unit/account-schemas.test.ts
// Purpose: Tests the account input rules that need no database: password strength,
//          the email link format, phone numbers, changing a password, and the
//          wording required to delete an account.

import { describe, expect, it } from 'vitest';
import {
  changePasswordSchema,
  deleteAccountSchema,
  passwordSchema,
  profileSchema,
  tokenSchema,
} from '../../src/accounts/schemas.js';

describe('passwordSchema', () => {
  it('accepts a password with a letter, a number and enough length', () => {
    expect(passwordSchema.safeParse('Passw0rd123').success).toBe(true);
    expect(passwordSchema.safeParse('abcdefg1').success).toBe(true);
  });

  it('rejects short passwords and passwords missing a letter or a number', () => {
    expect(passwordSchema.safeParse('Pw1').success).toBe(false);
    expect(passwordSchema.safeParse('onlyletters').success).toBe(false);
    expect(passwordSchema.safeParse('12345678').success).toBe(false);
  });

  it('rejects passwords that are too long', () => {
    expect(passwordSchema.safeParse(`a1${'x'.repeat(70)}`).success).toBe(false);
  });
});

describe('tokenSchema', () => {
  it('accepts the format of our links and rejects anything else', () => {
    expect(tokenSchema.safeParse('A'.repeat(43)).success).toBe(true);
    expect(tokenSchema.safeParse('short').success).toBe(false);
    expect(tokenSchema.safeParse(`${'A'.repeat(30)}!!`).success).toBe(false);
    expect(tokenSchema.safeParse('').success).toBe(false);
  });
});

describe('profileSchema', () => {
  it('accepts a name, a phone number, or an empty phone to clear it', () => {
    expect(profileSchema.safeParse({ fullName: 'Jane Doe' }).success).toBe(true);
    expect(profileSchema.safeParse({ phone: '+254 712 345 678' }).success).toBe(true);
    expect(profileSchema.safeParse({ phone: '' }).success).toBe(true);
  });

  it('rejects an invalid phone number, an empty request and unknown fields', () => {
    expect(profileSchema.safeParse({ phone: 'call me' }).success).toBe(false);
    expect(profileSchema.safeParse({}).success).toBe(false);
    expect(profileSchema.safeParse({ fullName: 'A', roles: ['super_admin'] }).success).toBe(false);
  });
});

describe('changePasswordSchema', () => {
  it('needs a different new password that is strong enough', () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'Old-pass-1', newPassword: 'New-pass-22' }).success,
    ).toBe(true);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'Same-pass-1', newPassword: 'Same-pass-1' }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'Old-pass-1', newPassword: 'weak' }).success,
    ).toBe(false);
  });
});

describe('deleteAccountSchema', () => {
  it('needs the password and the word DELETE', () => {
    expect(deleteAccountSchema.safeParse({ password: 'x', confirm: 'DELETE' }).success).toBe(true);
    expect(deleteAccountSchema.safeParse({ password: 'x', confirm: 'delete' }).success).toBe(false);
    expect(deleteAccountSchema.safeParse({ password: 'x' }).success).toBe(false);
  });
});

// File: backend/tests/unit/account-schemas.test.ts
// END OF FILE