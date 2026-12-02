// Project: Via Nostra
// File: backend/src/payments/routes.ts
// Purpose: The web addresses for payments that are confirmed later. The webhook
//          address is where the payment provider tells us a payment succeeded or
//          failed: its signature is checked on the exact bytes it sent, and it can be
//          repeated safely. With the test provider there is also a development
//          address that plays the provider's part, so the whole flow can be tried
//          without a real provider.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { config } from '../config.js';
import { pool } from '../db.js';
import { sendError, sendValidationError } from '../http.js';
import { settlePayment } from './attempts.js';
import { getPaymentProvider, getProviderByName } from './provider.js';

const providerParams = z.object({ provider: z.string().min(1).max(40) });
const devParams = z.object({
  reference: z.string().min(8).max(200),
  result: z.enum(['succeed', 'fail']),
});

export async function paymentRoutes(app: FastifyInstance): Promise<void> {
  // The webhook lives in its own scope so the body can stay exactly as the provider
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
        if (!provider) {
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