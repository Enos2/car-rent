// Project: Via Nostra
// File: backend/src/mfa/recovery.ts
// Purpose: Recovery codes for a lost phone: make eight single-use codes, and turn a
//          typed code into the fingerprint that is stored. Only the fingerprint is
//          saved, never the code itself.

import { createHash, randomInt } from 'node:crypto';

// No 0, 1, I or O, which are easy to mix up when copying by hand.
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_COUNT = 8;

export function generateRecoveryCodes(count: number = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const characters = Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    codes.add(`${characters.slice(0, 5)}-${characters.slice(5)}`);
  }
  return [...codes];
}

export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(input: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(input)).digest('hex');
}

// File: backend/src/mfa/recovery.ts
// END OF FILE