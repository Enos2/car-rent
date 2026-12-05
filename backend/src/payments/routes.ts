// Project: Via Nostra
// File: backend/src/payments/routes.ts
// Purpose: The web addresses for payments that are confirmed later. Providers that sign
//          their messages (the test provider) send them to /webhooks/payments/:provider,
//          where the signature is checked on the exact bytes sent. M-Pesa does not sign
//          its messages, so it sends them to /webhooks/mpesa/:secret, an address that
//          contains a long secret; the generic address refuses M-Pesa so nobody can
//          fake a payment there. Both can be repeated safely. With a test provider there
//          is also a development address that plays the provider's part.

import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { config } from '../config.js';
import { pool } from '../db.js';
import { sendError, sendValidationError } from '../http.js';
import { settlePayment } from './attempts.js';
import { getPaymentProvider, getProviderByName } from './provider.js';

const providerParams = z.object({ provider: z.string().min(1).max(40) });
const secretParams = z.object({ secret: z.string().min(1).max(200) });
const devParams = z.object({
  reference: z.string().min(8).max(200),
  result: z.enum(['succeed', 'fail']),
});

// Compares in a way that does not reveal, by timing, how much of the secret was right.
function secretMatches(given: string): boolean {
  const expected = config.mpesaCallbackSecret;
  if (!expected) {
    return false;
  }
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function paymentRoutes(app: FastifyInstance): Promise<void> {
  // The webhooks live in their own scope so the body can stay exactly as the provider
  // sent it: a signature is only valid for those exact bytes.
  await app.register(async (hooks) => {
    hooks.removeContentTypeParser('application/json');
    hooks.addContentTypeParser(
      'application/json',
      { parseAs: 'string', bodyLimit: 65_536 },
      (_request, body, done) => done(null, body),
    );

    hooks.post(
      '/webhooks/payments/:provider',
      { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const params = providerParams.safeParse(request.params);
        if (!params.success) {
          return sendValidationError(reply, params.error);
        }
        const provider = getProviderByName(params.data.provider);
        // Only providers whose messages carry a signature may use this address.
        if (!provider || provider.webhookAuth !== 'signed') {
          return sendError(reply, 404, 'Not Found', 'Unknown payment provider');
        }

        const raw = typeof request.body === 'string' ? request.body : '';
        const event = provider.parseWebhook(raw, request.headers);
        if (!event) {
          return sendError(reply, 400, 'Bad Request', 'The message could not be verified');
        }

        const result = await settlePayment(provider, event);
        request.log.info({ result, reference: event.reference }, 'Payment webhook processed');
        return { received: true };
      },
    );

    hooks.post(
      '/webhooks/mpesa/:secret',
      { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const params = secretParams.safeParse(request.params);
        const provider = getProviderByName('mpesa');
        if (!params.success || !provider || !secretMatches(params.data.secret)) {
          return sendError(reply, 404, 'Not Found', 'Not found');
        }

        const raw = typeof request.body === 'string' ? request.body : '';
        const event = provider.parseWebhook(raw, request.headers);
        if (event) {
          const result = await settlePayment(provider, event);
          request.log.info({ result, reference: event.reference }, 'M-Pesa callback processed');
        }
        // Safaricom only needs to hear that the message arrived.
        return { ResultCode: 0, ResultDesc: 'Accepted' };
      },
    );
  });

  // Development only, and only with the test provider: plays the provider's part.
  if (config.paymentProvider === 'test_async') {
    app.post('/dev/payments/:reference/:result', { preHandler: requireUser }, async (request, reply) => {
      const params = devParams.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const provider = getPaymentProvider();
      const found = await pool.query<{ amountMinor: number; currency: string; renterId: string }>(
        `SELECT a.amount_minor AS "amountMinor", a.currency, b.renter_id AS "renterId"
         FROM payment_attempts a JOIN bookings b ON b.id = a.booking_id
         WHERE a.provider = $1 AND a.provider_reference = $2`,
        [provider.name, params.data.reference],
      );
      const row = found.rows[0];
      if (!row || row.renterId !== currentAccount(request).id) {
        return sendError(reply, 404, 'Not Found', 'Payment not found');
      }

      const succeeded = params.data.result === 'succeed';
      const result = await settlePayment(provider, {
        reference: params.data.reference,
        status: succeeded ? 'succeeded' : 'failed',
        amountMinor: row.amountMinor,
        currency: row.currency.trim().toUpperCase(),
        ...(succeeded ? {} : { reason: 'Declined by the test provider' }),
      });
      return { result };
    });
  }
}

// File: backend/src/payments/routes.ts
// END OF FILE