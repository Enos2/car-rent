// Project: Via Nostra
// File: backend/src/payments/mpesa.ts
// Purpose: M-Pesa payments through Safaricom's Daraja API. The renter gets a prompt on
//          their phone (an "STK push") and enters their PIN; Safaricom then tells us the
//          result with a callback, and we can also ask Safaricom for the result ourselves
//          if the callback never arrives. Only Kenyan shillings in whole shillings are
//          accepted. Refunds and payouts are NOT sent automatically: they are recorded
//          with a "manual-" reference, and finance staff send the money by hand.

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { PaymentInputError } from './errors.js';
import type { PaymentProvider, WebhookEvent } from './provider.js';

const BASES = {
  sandbox: 'https://sandbox.safaricom.co.ke',
  production: 'https://api.safaricom.co.ke',
} as const;

// What Safaricom's result codes mean for the renter.
const FAILURES: Record<number, string> = {
  1: 'There was not enough money in the M-Pesa account',
  1032: 'The payment was cancelled on the phone',
  1037: 'The phone did not answer in time',
  2001: 'The M-Pesa PIN was wrong',
};

// Writes a Kenyan number the way Safaricom wants it (2547XXXXXXXX or 2541XXXXXXXX), or
// returns null when it is not a valid Kenyan mobile number.
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[\s()-]/g, '');
  if (/^\+?254[17]\d{8}$/.test(digits)) {
    return `254${digits.replace(/^\+?254/, '')}`;
  }
  if (/^0[17]\d{8}$/.test(digits)) {
    return `254${digits.slice(1)}`;
  }
  if (/^[17]\d{8}$/.test(digits)) {
    return `254${digits}`;
  }
  return null;
}

// Safaricom's timestamp, YYYYMMDDHHmmss, in Nairobi time (UTC+3).
function timestamp(): string {
  const nairobi = new Date(Date.now() + 3 * 3_600_000);
  const two = (value: number) => String(value).padStart(2, '0');
  return (
    `${nairobi.getUTCFullYear()}${two(nairobi.getUTCMonth() + 1)}${two(nairobi.getUTCDate())}` +
    `${two(nairobi.getUTCHours())}${two(nairobi.getUTCMinutes())}${two(nairobi.getUTCSeconds())}`
  );
}

function password(stamp: string): string {
  return Buffer.from(`${config.mpesaShortcode}${config.mpesaPasskey}${stamp}`).toString('base64');
}

async function timedFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.token;
  }
  const credentials = Buffer.from(`${config.mpesaConsumerKey}:${config.mpesaConsumerSecret}`).toString('base64');
  const response = await timedFetch(`${BASES[config.mpesaEnv]}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` },
  });
  const json = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: string };
  if (!response.ok || !json.access_token) {
    throw new Error('M-Pesa sign-in failed');
  }
  cached = { token: json.access_token, expiresAt: Date.now() + Number(json.expires_in ?? 3000) * 1000 };
  return cached.token;
}

async function post(path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const token = await accessToken();
  const response = await timedFetch(`${BASES[config.mpesaEnv]}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (response.status === 401) {
    cached = null;
  }
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, json };
}

const callbackSchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      CheckoutRequestID: z.string().min(8).max(200),
      ResultCode: z.coerce.number().int(),
      ResultDesc: z.string().max(300).default(''),
      CallbackMetadata: z
        .object({
          Item: z.array(z.object({ Name: z.string(), Value: z.union([z.string(), z.number()]).optional() })),
        })
        .optional(),
    }),
  }),
});

export const mpesaProvider: PaymentProvider = {
  name: 'mpesa',
  asynchronous: true,
  webhookAuth: 'secret_url',

  async charge() {
    throw new Error('M-Pesa confirms payments later; use startCharge');
  },

  async startCharge(input) {
    if (input.currency.trim() !== 'KES') {
      throw new PaymentInputError('M-Pesa takes Kenyan shillings only, and this car is priced in another currency.');
    }
    if (input.amountMinor % 100 !== 0) {
      throw new PaymentInputError('M-Pesa takes whole shillings only. Ask the owner to price this car in whole shillings.');
    }
    const phone = normalizeKenyanPhone(input.phone ?? '');
    if (!phone) {
      throw new PaymentInputError('Enter your M-Pesa phone number, for example 0712 345 678.');
    }

    const stamp = timestamp();
    const { status, json } = await post('/mpesa/stkpush/v1/processrequest', {
      BusinessShortCode: config.mpesaShortcode,
      Password: password(stamp),
      Timestamp: stamp,
      TransactionType: config.mpesaTransactionType,
      Amount: input.amountMinor / 100,
      PartyA: phone,
      PartyB: config.mpesaPartyB || config.mpesaShortcode,
      PhoneNumber: phone,
      CallBackURL: `${config.mpesaCallbackBaseUrl}/api/v1/webhooks/mpesa/${config.mpesaCallbackSecret}`,
      AccountReference: 'ViaNostra',
      TransactionDesc: 'Car rental',
    });

    const checkout = typeof json.CheckoutRequestID === 'string' ? json.CheckoutRequestID : '';
    if (status !== 200 || String(json.ResponseCode) !== '0' || !checkout) {
      console.error('M-Pesa refused the payment request:', status, json.errorCode ?? json.ResponseCode, json.errorMessage ?? json.ResponseDescription);
      if (status === 400) {
        throw new PaymentInputError('M-Pesa could not send a request to that phone number. Check it and try again.');
      }
      throw new Error('M-Pesa is not available right now');
    }
    return {
      reference: checkout,
      checkoutUrl: null,
      instructions: 'Check your phone and enter your M-Pesa PIN to approve the payment.',
    };
  },

  // Recorded in the books; finance staff send the money by hand from the M-Pesa app.
  async refund() {
    return { reference: `manual-${randomUUID()}` };
  },

  async payout() {
    return { reference: `manual-${randomUUID()}` };
  },

  parseWebhook(rawBody) {
    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return null;
    }
    const parsed = callbackSchema.safeParse(json);
    if (!parsed.success) {
      return null;
    }
    const callback = parsed.data.Body.stkCallback;
    const items = callback.CallbackMetadata?.Item ?? [];
    const value = (name: string) => items.find((item) => item.Name === name)?.Value;

    if (callback.ResultCode === 0) {
      const amount = Number(value('Amount'));
      const code = value('MpesaReceiptNumber');
      const event: WebhookEvent = {
        reference: callback.CheckoutRequestID,
        status: 'succeeded',
        // A missing amount becomes 0, which never matches, so a person checks the payment.
        amountMinor: Number.isFinite(amount) ? Math.round(amount * 100) : 0,
        currency: 'KES',
      };
      if (typeof code === 'string' && /^[A-Z0-9]{8,14}$/.test(code)) {
        event.providerReceipt = code;
      }
      return event;
    }
    return {
      reference: callback.CheckoutRequestID,
      status: 'failed',
      amountMinor: 0,
      currency: 'KES',
      reason: FAILURES[callback.ResultCode] ?? (callback.ResultDesc || 'The payment did not go through'),
    };
  },

  // Asks Safaricom what happened to a payment whose callback never arrived. Returns null
  // while the payment is still being processed.
  async queryStatus(reference, expected) {
    const stamp = timestamp();
    const { json } = await post('/mpesa/stkpushquery/v1/query', {
      BusinessShortCode: config.mpesaShortcode,
      Password: password(stamp),
      Timestamp: stamp,
      CheckoutRequestID: reference,
    });
    if (json.ResultCode === undefined || json.ResultCode === null) {
      return null;
    }
    const code = Number(json.ResultCode);
    if (!Number.isInteger(code)) {
      return null;
    }
    if (code === 0) {
      // The amount is the one we asked for: Safaricom's answer does not repeat it.
      return { reference, status: 'succeeded', amountMinor: expected.amountMinor, currency: expected.currency };
    }
    return {
      reference,
      status: 'failed',
      amountMinor: 0,
      currency: expected.currency,
      reason: FAILURES[code] ?? String(json.ResultDesc ?? 'The payment did not go through').slice(0, 300),
    };
  },
};

// File: backend/src/payments/mpesa.ts
// END OF FILE