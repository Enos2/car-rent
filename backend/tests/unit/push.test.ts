// Project: Via Nostra
// File: backend/tests/unit/push.test.ts
// Purpose: Tests the push building blocks without a database: which push addresses are
//          accepted, and how dead addresses are picked out of the push service's answer.

import { describe, expect, it } from 'vitest';
import { tokensToRemove } from '../../src/push/expo.js';
import { registerPushSchema, removePushSchema } from '../../src/push/schemas.js';

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';

describe('push schemas', () => {
  it('accept a real-looking address with a known platform', () => {
    expect(registerPushSchema.safeParse({ token: TOKEN, platform: 'ios' }).success).toBe(true);
    expect(registerPushSchema.safeParse({ token: 'ExpoPushToken[abcdefghijklmnop]', platform: 'android' }).success).toBe(true);
    expect(removePushSchema.safeParse({ token: TOKEN }).success).toBe(true);
  });

  it('refuse made-up addresses, other platforms and extra fields', () => {
    for (const token of ['', 'abc', 'ExponentPushToken[short]', 'ExponentPushToken[abcdefghijklmnop', '<script>']) {
      expect(registerPushSchema.safeParse({ token, platform: 'ios' }).success).toBe(false);
    }
    expect(registerPushSchema.safeParse({ token: TOKEN, platform: 'web' }).success).toBe(false);
    expect(registerPushSchema.safeParse({ token: TOKEN, platform: 'ios', admin: true }).success).toBe(false);
  });
});

describe('tokensToRemove', () => {
  const messages = ['a', 'b', 'c'].map((letter) => ({
    to: `ExponentPushToken[${letter.repeat(12)}]`,
    title: 't',
    body: 'b',
    data: { link: null },
  }));

  it('picks out only the addresses the push service says no longer exist', () => {
    const tickets = [
      { status: 'ok' },
      { status: 'error', details: { error: 'DeviceNotRegistered' } },
      { status: 'error', details: { error: 'MessageRateExceeded' } },
    ];
    expect(tokensToRemove(messages, tickets)).toEqual([messages[1]?.to]);
  });

  it('copes with missing or extra tickets', () => {
    expect(tokensToRemove(messages, [])).toEqual([]);
    expect(
      tokensToRemove(messages.slice(0, 1), [
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
        { status: 'error', details: { error: 'DeviceNotRegistered' } },
      ]),
    ).toEqual([messages[0]?.to]);
  });
});

// File: backend/tests/unit/push.test.ts
// END OF FILE