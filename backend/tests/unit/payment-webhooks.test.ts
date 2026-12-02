// Project: Via Nostra
// File: backend/tests/unit/payment-webhooks.test.ts
// Purpose: Tests the payment provider's messages without a database: signatures that
//          are right, wrong, altered or too old; and the test provider reading a
//          signed message, refusing a bad one, and making payment references.

import { describe, expect, it } from 'vitest';
import { testAsyncProvider, testProvider } from '../../src/payments/provider.js';
import { SIGNATURE_HEADER, TOLERANCE_SECONDS, signPayload, verifySignature } from '../../src/payments/signature.js';

const SECRET = process.env.PAYMENT_WEBHOOK_SECRET ?? '';
const BODY = JSON.stringify({ hello: 'world' });
const NOW = 1_800_000_000;

describe('webhook signatures', () => {
  it('uses a secret that is long enough in the tests', () => {
    expect(SECRET.length).toBeGreaterThanOrEqual(32);
  });

  it('accepts a message signed with the right secret', () => {
    const header = signPayload(SECRET, BODY, NOW);
    expect(verifySignature(SECRET, BODY, header, NOW)).toBe(true);
  });

  it('refuses a wrong secret, an altered body and a missing or empty signature', () => {
    const header = signPayload(SECRET, BODY, NOW);
    expect(verifySignature('another-secret-another-secret-12345', BODY, header, NOW)).toBe(false);
    expect(verifySignature(SECRET, BODY.replace('world', 'WORLD'), header, NOW)).toBe(false);
    expect(verifySignature(SECRET, BODY, undefined, NOW)).toBe(false);
    expect(verifySignature(SECRET, BODY, '', NOW)).toBe(false);
    expect(verifySignature('', BODY, header, NOW)).toBe(false);
  });

  it('refuses a message that is too old or too far in the future, but allows a small difference', () => {
    const header = signPayload(SECRET, BODY, NOW);
    expect(verifySignature(SECRET, BODY, header, NOW + TOLERANCE_SECONDS)).toBe(true);
    expect(verifySignature(SECRET, BODY, header, NOW + TOLERANCE_SECONDS + 1)).toBe(false);
    expect(verifySignature(SECRET, BODY, header, NOW - TOLERANCE_SECONDS - 1)).toBe(false);
  });

  it('refuses a changed time, because the time is part of what is signed', () => {
    const header = signPayload(SECRET, BODY, NOW);
    const moved = header.replace(`t=${NOW}`, `t=${NOW + 10}`);
    expect(verifySignature(SECRET, BODY, moved, NOW + 10)).toBe(false);
  });

  it('refuses damaged headers instead of crashing', () => {
    for (const header of ['garbage', 't=abc,v1=zzz', `t=${NOW}`, `t=${NOW},v1=${'0'.repeat(63)}`, `,,,`, 'v1=']) {
      expect(verifySignature(SECRET, BODY, header, NOW)).toBe(false);
    }
  });
});

describe('the test providers', () => {
  const input = { bookingId: 'b', attemptId: 'a', amountMinor: 100, currency: 'USD' };
  const event = {
    event: 'payment.succeeded',
    reference: 'testasync_reference_123',
    amountMinor: 25000,
    currency: 'usd',
  };

  it('start a payment with a new reference each time', async () => {
    const first = await testAsyncProvider.startCharge(input);
    const second = await testAsyncProvider.startCharge(input);
    expect(first.reference).toMatch(/^testasync_/);
    expect(first.reference).not.toBe(second.reference);
    expect(testAsyncProvider.asynchronous).toBe(true);
    expect(testProvider.asynchronous).toBe(false);
  });

  it('read a signed message, and make the currency upper case', () => {
    const raw = JSON.stringify(event);
    const headers = { [SIGNATURE_HEADER]: signPayload(SECRET, raw) };
    expect(testAsyncProvider.parseWebhook(raw, headers)).toEqual({
      reference: 'testasync_reference_123',
      status: 'succeeded',
      amountMinor: 25000,
      currency: 'USD',
    });
    const failed = JSON.stringify({ ...event, event: 'payment.failed', reason: 'No funds' });
    expect(
      testAsyncProvider.parseWebhook(failed, { [SIGNATURE_HEADER]: signPayload(SECRET, failed) })?.status,
    ).toBe('failed');
  });

  it('refuse an unsigned, wrongly signed, damaged or strange message', () => {
    const raw = JSON.stringify(event);
    expect(testAsyncProvider.parseWebhook(raw, {})).toBeNull();
    expect(
      testAsyncProvider.parseWebhook(raw, { [SIGNATURE_HEADER]: signPayload('wrong-secret-wrong-secret-123456', raw) }),
    ).toBeNull();

    const signedBad = (text: string) =>
      testAsyncProvider.parseWebhook(text, { [SIGNATURE_HEADER]: signPayload(SECRET, text) });
    expect(signedBad('not json')).toBeNull();
    expect(signedBad(JSON.stringify({ ...event, amountMinor: -5 }))).toBeNull();
    expect(signedBad(JSON.stringify({ ...event, amountMinor: 1.5 }))).toBeNull();
    expect(signedBad(JSON.stringify({ ...event, event: 'payment.refunded' }))).toBeNull();
    expect(signedBad(JSON.stringify({ ...event, extra: 'field' }))).toBeNull();
    expect(signedBad(JSON.stringify({ reference: 'x' }))).toBeNull();
  });

  it('the instant provider ignores webhooks and the async one cannot charge instantly', async () => {
    const raw = JSON.stringify(event);
    expect(testProvider.parseWebhook(raw, { [SIGNATURE_HEADER]: signPayload(SECRET, raw) })).toBeNull();
    await expect(testAsyncProvider.charge(input)).rejects.toThrow();
    await expect(testProvider.startCharge(input)).rejects.toThrow();
  });
});

// File: backend/tests/unit/payment-webhooks.test.ts
// END OF FILE