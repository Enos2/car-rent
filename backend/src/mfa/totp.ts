// Project: Via Nostra
// File: backend/src/mfa/totp.ts
// Purpose: The one-time codes of authenticator apps (the standard "TOTP" method): make
//          a secret, turn it into the link the app reads, work out the code for a
//          moment in time, and check a code with a small allowance for clock drift.
//          A code that was already used is refused, so it cannot be replayed.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;
export const DIGITS = 6;

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const character of clean) {
    const index = ALPHABET.indexOf(character);
    if (index === -1) {
      throw new Error('Invalid base32 text');
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function newSecret(): string {
  return base32Encode(randomBytes(20));
}

export function hotp(secret: Buffer, counter: number, digits = DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = createHmac('sha1', secret).update(message).digest();
  const offset = hash[hash.length - 1]! & 0x0f;
  const binary =
    ((hash[offset]! & 0x7f) << 24) |
    ((hash[offset + 1]! & 0xff) << 16) |
    ((hash[offset + 2]! & 0xff) << 8) |
    (hash[offset + 3]! & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function stepFor(timeMs: number): number {
  return Math.floor(timeMs / 1000 / STEP_SECONDS);
}

export function generateTotp(secretBase32: string, timeMs: number = Date.now()): string {
  return hotp(base32Decode(secretBase32), stepFor(timeMs));
}

// Returns the time step the code belongs to, or null when the code is wrong. Only steps
// after lastStep are accepted, so each code works once.
export function verifyTotp(
  secretBase32: string,
  code: string,
  options: { timeMs?: number; lastStep?: number | null; window?: number } = {},
): number | null {
  if (!/^\d{6}$/.test(code)) {
    return null;
  }
  const secret = base32Decode(secretBase32);
  const current = stepFor(options.timeMs ?? Date.now());
  const window = options.window ?? 1;
  const last = options.lastStep ?? -1;
  const given = Buffer.from(code);

  for (let step = current - window; step <= current + window; step += 1) {
    if (step <= last) {
      continue;
    }
    const expected = Buffer.from(hotp(secret, step));
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      return step;
    }
  }
  return null;
}

export function otpauthUrl(email: string, secretBase32: string, issuer = 'Via Nostra'): string {
  const label = encodeURIComponent(`${issuer}:${email}`);
  return (
    `otpauth://totp/${label}?secret=${secretBase32}` +
    `&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`
  );
}

// File: backend/src/mfa/totp.ts
// END OF FILE