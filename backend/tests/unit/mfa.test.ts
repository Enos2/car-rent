// Project: Via Nostra
// File: backend/tests/unit/mfa.test.ts
// Purpose: Tests the two-factor building blocks without a database, using the official
//          test values published with the standards (RFC 4226 and RFC 6238): the codes
//          must match exactly, old codes cannot be reused, secrets encrypt and decrypt,
//          tampering is detected, and recovery codes look and hash correctly.

import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../../src/mfa/crypto.js';
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from '../../src/mfa/recovery.js';
import {
  base32Decode,
  base32Encode,
  generateTotp,
  hotp,
  newSecret,
  otpauthUrl,
  verifyTotp,
} from '../../src/mfa/totp.js';

const RFC_SECRET = Buffer.from('12345678901234567890');
const RFC_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('hotp (RFC 4226 test values)', () => {
  it('produces the official codes for counters 0 to 9', () => {
    const expected = [
      '755224',
      '287082',
      '359152',
      '969429',
      '338314',
      '254676',
      '287922',
      '162583',
      '399871',
      '520489',
    ];
    expected.forEach((code, counter) => expect(hotp(RFC_SECRET, counter)).toBe(code));
  });
});

describe('base32', () => {
  it('matches the known encoding and decodes it back', () => {
    expect(base32Encode(RFC_SECRET)).toBe(RFC_BASE32);
    expect(base32Decode(RFC_BASE32).equals(RFC_SECRET)).toBe(true);
    expect(base32Decode('gezd gndv-gy3t qojq gezd gnbv gy3t qojq').equals(RFC_SECRET)).toBe(true);
  });

  it('round-trips random secrets and rejects bad characters', () => {
    for (let index = 0; index < 20; index += 1) {
      const secret = newSecret();
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(base32Encode(base32Decode(secret))).toBe(secret);
    }
    expect(() => base32Decode('not base32!')).toThrow();
  });
});

describe('totp (RFC 6238 test values)', () => {
  it('produces the official codes at the official times', () => {
    expect(generateTotp(RFC_BASE32, 59_000)).toBe('287082');
    expect(generateTotp(RFC_BASE32, 1_111_111_109_000)).toBe('081804');
    expect(generateTotp(RFC_BASE32, 1_111_111_111_000)).toBe('050471');
    expect(generateTotp(RFC_BASE32, 1_234_567_890_000)).toBe('005924');
    expect(generateTotp(RFC_BASE32, 2_000_000_000_000)).toBe('279037');
  });
});

describe('verifyTotp', () => {
  const now = 59_000; // time step 1

  it('accepts the current code and one step either side, but nothing further away', () => {
    expect(verifyTotp(RFC_BASE32, '287082', { timeMs: now })).toBe(1);
    expect(verifyTotp(RFC_BASE32, '755224', { timeMs: now })).toBe(0);
    expect(verifyTotp(RFC_BASE32, '359152', { timeMs: now })).toBe(2);
    expect(verifyTotp(RFC_BASE32, '969429', { timeMs: now })).toBeNull();
  });

  it('refuses a code that was already used, but accepts a newer one', () => {
    expect(verifyTotp(RFC_BASE32, '287082', { timeMs: now, lastStep: 1 })).toBeNull();
    expect(verifyTotp(RFC_BASE32, '755224', { timeMs: now, lastStep: 1 })).toBeNull();
    expect(verifyTotp(RFC_BASE32, '359152', { timeMs: now, lastStep: 1 })).toBe(2);
  });

  it('refuses anything that is not six digits', () => {
    for (const code of ['', '12345', '1234567', 'abcdef', '28 7082']) {
      expect(verifyTotp(RFC_BASE32, code, { timeMs: now })).toBeNull();
    }
  });
});

describe('otpauthUrl', () => {
  it('holds the secret, the issuer and the account name', () => {
    const url = otpauthUrl('jane@example.com', RFC_BASE32);
    expect(url.startsWith('otpauth://totp/')).toBe(true);
    expect(url).toContain(`secret=${RFC_BASE32}`);
    expect(url).toContain('issuer=Via%20Nostra');
    expect(url).toContain(encodeURIComponent('jane@example.com'));
  });
});

describe('secret encryption', () => {
  it('encrypts and decrypts, and never stores the secret as it is', () => {
    const secret = newSecret();
    const stored = encryptSecret(secret);
    expect(stored).not.toContain(secret);
    expect(decryptSecret(stored)).toBe(secret);
  });

  it('gives a different result each time for the same secret', () => {
    expect(encryptSecret('SAME')).not.toBe(encryptSecret('SAME'));
  });

  it('notices tampering and unreadable data', () => {
    const stored = encryptSecret(newSecret());
    const parts = stored.split('.');
    const damaged = [...parts.slice(0, 3), `${parts[3]}AAAA`].join('.');
    expect(() => decryptSecret(damaged)).toThrow();
    expect(() => decryptSecret('garbage')).toThrow();
    expect(() => decryptSecret('')).toThrow();
  });
});

describe('recovery codes', () => {
  it('makes eight different codes in a readable format', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const code of codes) {
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    }
  });

  it('treats capital letters, spaces and dashes as the same code', () => {
    expect(normalizeRecoveryCode(' abcde-fghjk ')).toBe('ABCDEFGHJK');
    expect(hashRecoveryCode('abcde-fghjk')).toBe(hashRecoveryCode('ABCDE FGHJK'));
    expect(hashRecoveryCode('ABCDE-FGHJK')).not.toBe(hashRecoveryCode('ABCDE-FGHJL'));
  });
});

// File: backend/tests/unit/mfa.test.ts
// END OF FILE