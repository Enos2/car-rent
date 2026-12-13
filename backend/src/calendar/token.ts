// Project: Via Nostra
// File: backend/src/calendar/token.ts
// Purpose: Short-lived private links for calendar files. A phone cannot send a login with a
//          plain link, so the app asks the API for a link that works for one booking, for
//          one role, for 5 minutes, and nothing else. The link is signed with a key made
//          from the server secret, so it cannot be changed or reused for anything else
//          (it is not a login).

import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

export type CalendarRole = 'renter' | 'owner';

function key(): Buffer {
  return createHmac('sha256', config.jwtSecret).update('calendar-file-links').digest();
}

function encode(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

export function signCalendarToken(bookingId: string, role: CalendarRole, ttlMs = 5 * 60_000): string {
  const payload = encode(JSON.stringify({ b: bookingId, r: role, e: Date.now() + ttlMs }));
  const signature = encode(createHmac('sha256', key()).update(payload).digest());
  return `${payload}.${signature}`;
}

// Returns what the link is for, or null when it was changed, is not ours, or has expired.
export function verifyCalendarToken(token: string): { bookingId: string; role: CalendarRole } | null {
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) {
    return null;
  }
  const expected = createHmac('sha256', key()).update(payload).digest();
  const given = Buffer.from(signature, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      b?: unknown;
      r?: unknown;
      e?: unknown;
    };
    if (
      typeof data.b !== 'string' ||
      (data.r !== 'renter' && data.r !== 'owner') ||
      typeof data.e !== 'number' ||
      data.e < Date.now()
    ) {
      return null;
    }
    return { bookingId: data.b, role: data.r };
  } catch {
    return null;
  }
}

// File: backend/src/calendar/token.ts
// END OF FILE