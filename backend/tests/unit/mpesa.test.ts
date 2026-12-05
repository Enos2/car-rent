// Project: Via Nostra
// File: backend/tests/unit/mpesa.test.ts
// Purpose: Tests the M-Pesa building blocks without a network: Kenyan phone numbers in
//          every common writing, Safaricom's callback messages (paid, cancelled, wrong
//          PIN, damaged, missing amount), refusing a payment that M-Pesa cannot take
//          (wrong currency, cents, no phone), and that refunds and payouts are recorded
//          for finance staff to send by hand.

import { describe, expect, it } from 'vitest';
import { PaymentInputError } from '../../src/payments/errors.js';
import { mpesaProvider, normalizeKenyanPhone } from '../../src/payments/mpesa.js';

function callback(code: number, items: Array<{ Name: string; Value: string | number }> = []) {
  return JSON.stringify({
    Body: {
      stkCallback: {
        MerchantRequestID: 'm1',
        CheckoutRequestID: 'ws_CO_12345678',
        ResultCode: code,
        ResultDesc: 'Some words from Safaricom',
        ...(items.length > 0 ? { CallbackMetadata: { Item: items } } : {}),
      },
    },
  });
}

const PAID = [
  { Name: 'Amount', Value: 250 },
  { Name: 'MpesaReceiptNumber', Value: 'QGH7TEST01' },
  { Name: 'TransactionDate', Value: 20261201120000 },
  { Name: 'PhoneNumber', Value: 254712345678 },
];

describe('normalizeKenyanPhone', () => {
  it('accepts the usual ways of writing a Kenyan mobile number', () => {
    for (const text of ['0712345678', '0712 345 678', '+254712345678', '254712345678', '712345678', '0712-345-678', '(0712) 345678']) {
      expect(normalizeKenyanPhone(text), text).toBe('254712345678');
    }
    expect(normalizeKenyanPhone('0112345678')).toBe('254112345678');
  });

  it('refuses everything else', () => {
    for (const text of ['', '07123', '0812345678', '+255712345678', '07123456789', 'call me', '254 7123456789']) {
      expect(normalizeKenyanPhone(text), text).toBeNull();
    }
  });
});

describe('Safaricom callbacks', () => {
  it('reads a paid callback, with the amount in cents and the M-Pesa code', () => {
    expect(mpesaProvider.parseWebhook(callback(0, PAID), {})).toEqual({
      reference: 'ws_CO_12345678',
      status: 'succeeded',
      amountMinor: 25000,
      currency: 'KES',
      providerReceipt: 'QGH7TEST01',
    });
  });

  it('reads a cancelled, a wrong-PIN and an unknown failure with a clear reason', () => {
    expect(mpesaProvider.parseWebhook(callback(1032), {})).toMatchObject({
      status: 'failed',
      reason: 'The payment was cancelled on the phone',
    });
    expect(mpesaProvider.parseWebhook(callback(2001), {})).toMatchObject({ reason: 'The M-Pesa PIN was wrong' });
    expect(mpesaProvider.parseWebhook(callback(9999), {})).toMatchObject({
      status: 'failed',
      reason: 'Some words from Safaricom',
    });
  });

  it('turns a paid callback without an amount into an amount of 0, so a person checks it', () => {
    const event = mpesaProvider.parseWebhook(callback(0, [{ Name: 'MpesaReceiptNumber', Value: 'QGH7TEST01' }]), {});
    expect(event?.status).toBe('succeeded');
    expect(event?.amountMinor).toBe(0);
  });

  it('ignores a strange M-Pesa code instead of storing it', () => {
    const odd = PAID.map((item) => (item.Name === 'MpesaReceiptNumber' ? { ...item, Value: '<script>' } : item));
    expect(mpesaProvider.parseWebhook(callback(0, odd), {})?.providerReceipt).toBeUndefined();
  });

  it('refuses damaged or unrelated messages', () => {
    for (const text of ['', 'not json', '{}', JSON.stringify({ Body: {} }), JSON.stringify({ Body: { stkCallback: { ResultCode: 0 } } })]) {
      expect(mpesaProvider.parseWebhook(text, {}), text).toBeNull();
    }
  });
});

describe('starting a payment', () => {
  const base = { bookingId: 'b', attemptId: 'a', amountMinor: 25000, currency: 'KES', phone: '0712345678' };

  it('refuses money that is not Kenyan shillings, not whole shillings, or has no valid phone', async () => {
    await expect(mpesaProvider.startCharge({ ...base, currency: 'USD' })).rejects.toBeInstanceOf(PaymentInputError);
    await expect(mpesaProvider.startCharge({ ...base, amountMinor: 25050 })).rejects.toBeInstanceOf(PaymentInputError);
    await expect(mpesaProvider.startCharge({ ...base, phone: '12345' })).rejects.toBeInstanceOf(PaymentInputError);
    const { phone: _phone, ...withoutPhone } = base;
    await expect(mpesaProvider.startCharge(withoutPhone)).rejects.toBeInstanceOf(PaymentInputError);
  });

  it('cannot charge at once, because M-Pesa always confirms later', async () => {
    await expect(mpesaProvider.charge({ bookingId: 'b', amountMinor: 100, currency: 'KES' })).rejects.toThrow();
  });
});

describe('refunds and payouts', () => {
  it('are recorded with a manual reference, for finance staff to send by hand', async () => {
    const refund = await mpesaProvider.refund({ bookingId: 'b', amountMinor: 100, currency: 'KES' });
    const payout = await mpesaProvider.payout({ payoutId: 'p', amountMinor: 100, currency: 'KES', destination: 'x' });
    expect(refund.reference).toMatch(/^manual-/);
    expect(payout.reference).toMatch(/^manual-/);
    expect(refund.reference).not.toBe(payout.reference);
  });
});

// File: backend/tests/unit/mpesa.test.ts
// END OF FILE