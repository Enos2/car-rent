// Project: Via Nostra
// File: backend/src/payments/signature.ts
// Purpose: Signs and checks the messages a payment provider sends us (webhooks). A
//          message carries a time and a signature made with a secret only the provider
//          and we know. A message with a wrong signature, an altered body or an old
//          time is refused, so nobody can fake "payment received".

import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-vianostra-signature';
export const TOLERANCE_SECONDS = 300;

function macFor(secret: string, timestamp: number, rawBody: string): Buffer {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest();
}

export function signPayload(
  secret: string,
  rawBody: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  return `t=${timestampSeconds},v1=${macFor(secret, timestampSeconds, rawBody).toString('hex')}`;
}

export function verifySignature(
  secret: string,
  rawBody: string,
  header: string | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !header) {
    return false;
  }

  const parts = new Map<string, string>();
  for (const piece of header.split(',')) {
    const index = piece.indexOf('=');
    if (index > 0) {
      parts.set(piece.slice(0, index).trim(), piece.slice(index + 1).trim());
    }
  }

  const timestamp = Number(parts.get('t'));
  const given = parts.get('v1') ?? '';
  if (!Number.isInteger(timestamp) || !/^[0-9a-f]{64}$/.test(given)) {
    return false;
  }
  if (Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) {
    return false;
  }

  const expected = macFor(secret, timestamp, rawBody);
  const actual = Buffer.from(given, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// File: backend/src/payments/signature.ts
// END OF FILE