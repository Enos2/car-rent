// Project: Via Nostra
// File: backend/src/payments/provider.ts
// Purpose: The payment provider, the part that actually moves money in and out. M-Pesa
//          (Kenya) is the real one. Two TEST providers exist so everything works without
//          real money: "test" confirms a payment instantly, and "test_async" behaves like
//          a real provider (the payment is confirmed later by a signed message). Every
//          provider is an object of the same shape, so nothing else in the code changes
//          when one is added.

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { mpesaProvider } from './mpesa.js';
import { SIGNATURE_HEADER, verifySignature } from './signature.js';

export type ProviderResult = { reference: string };

// What starting a payment with a provider that confirms later gives back.
export type ChargeStart = {
  reference: string;
  checkoutUrl: string | null;
  instructions: string;
};

// What a provider's message about one payment says, after it has been checked.
export type WebhookEvent = {
  reference: string;
  status: 'succeeded' | 'failed';
  amountMinor: number;
  currency: string;
  reason?: string;
  // The provider's own transaction code, for example M-Pesa's, shown on receipts.
  providerReceipt?: string;
};

export type PaymentProvider = {
  name: string;
  // True when the provider confirms a payment later, through a message.
  asynchronous: boolean;
  // How its messages are trusted: a signature on them, a secret in the address they are
  // sent to, or not at all (the instant test provider gets no messages).
  webhookAuth: 'signed' | 'secret_url' | 'none';
  charge(input: { bookingId: string; amountMinor: number; currency: string }): Promise<ProviderResult>;
  startCharge(input: {
    bookingId: string;
    attemptId: string;
    amountMinor: number;
    currency: string;
    phone?: string;
  }): Promise<ChargeStart>;
  refund(input: { bookingId: string; amountMinor: number; currency: string }): Promise<ProviderResult>;
  payout(input: {
    payoutId: string;
    amountMinor: number;
    currency: string;
    destination: string;
  }): Promise<ProviderResult>;
  // Checks a provider message and returns what it says, or null when it cannot be trusted.
  parseWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): WebhookEvent | null;
  // Asks the provider what happened to a payment whose message never arrived. Returns
  // null while it is still being processed. Only providers that can do this have it.
  queryStatus?(
    reference: string,
    expected: { amountMinor: number; currency: string },
  ): Promise<WebhookEvent | null>;
};

export const testProvider: PaymentProvider = {
  name: 'test',
  asynchronous: false,
  webhookAuth: 'none',
  async charge() {
    return { reference: `test_charge_${randomUUID()}` };
  },
  async startCharge() {
    throw new Error('The test provider confirms payments at once; it does not start them');
  },
  async refund() {
    return { reference: `test_refund_${randomUUID()}` };
  },
  async payout() {
    return { reference: `test_payout_${randomUUID()}` };
  },
  parseWebhook() {
    return null;
  },
};

const testEventSchema = z.strictObject({
  event: z.enum(['payment.succeeded', 'payment.failed']),
  reference: z.string().min(8).max(200),
  amountMinor: z.number().int().min(1).max(2_000_000_000),
  currency: z.string().length(3).toUpperCase(),
  reason: z.string().max(300).optional(),
});

export const testAsyncProvider: PaymentProvider = {
  name: 'test_async',
  asynchronous: true,
  webhookAuth: 'signed',
  async charge() {
    throw new Error('This provider confirms payments later; use startCharge');
  },
  async startCharge() {
    return {
      reference: `testasync_${randomUUID()}`,
      checkoutUrl: null,
      instructions: 'Test payment: use the "simulate" buttons on the booking page.',
    };
  },
  async refund() {
    return { reference: `testasync_refund_${randomUUID()}` };
  },
  async payout() {
    return { reference: `testasync_payout_${randomUUID()}` };
  },
  parseWebhook(rawBody, headers) {
    const header = headers[SIGNATURE_HEADER];
    const value = Array.isArray(header) ? header[0] : header;
    if (!verifySignature(config.paymentWebhookSecret, rawBody, value)) {
      return null;
    }
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return null;
    }
    const parsed = testEventSchema.safeParse(json);
    if (!parsed.success) {
      return null;
    }
    return {
      reference: parsed.data.reference,
      status: parsed.data.event === 'payment.succeeded' ? 'succeeded' : 'failed',
      amountMinor: parsed.data.amountMinor,
      currency: parsed.data.currency,
      ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
    };
  },
};

export function getPaymentProvider(): PaymentProvider {
  switch (config.paymentProvider) {
    case 'mpesa':
      return mpesaProvider;
    case 'test_async':
      return testAsyncProvider;
    default:
      return testProvider;
  }
}

// Only the provider the server is set up for may send us messages.
export function getProviderByName(name: string): PaymentProvider | null {
  const provider = getPaymentProvider();
  return provider.name === name ? provider : null;
}

// File: backend/src/payments/provider.ts
// END OF FILE