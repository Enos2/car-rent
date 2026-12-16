// Project: Via Nostra
// File: backend/src/extensions/routes.ts
// Purpose: The web addresses for extending a rental: the renter asks what a new return date
//          would cost (the price only, never the commission), extends (paid at once with an
//          instant provider, or started with M-Pesa and confirmed later), and the renter and
//          the owner see the extensions of a booking. A renter sees what they paid; an
//          owner sees their own share.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { getBookingItem } from '../bookings/repository.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { PaymentInputError } from '../payments/errors.js';
import { getPaymentProvider } from '../payments/provider.js';
import { extendBookingNow, quoteExtension, startAsyncExtension } from './service.js';
import type { Evaluation } from './service.js';

const quoteSchema = z.strictObject({ newEndDate: z.iso.date() });
const extendSchema = z.strictObject({
  newEndDate: z.iso.date(),
  phone: z.string().trim().max(20).optional(),
});

function refusal(reply: Parameters<typeof sendError>[0], outcome: Extract<Evaluation, { ok: false }>) {
  switch (outcome.reason) {
    case 'not_found':
      return sendError(reply, 404, 'Not Found', outcome.message);
    case 'date':
    case 'too_long':
    case 'too_large':
      return sendError(reply, 400, 'Bad Request', outcome.message);
    default:
      return sendError(reply, 409, 'Conflict', outcome.message);
  }
}

// What the renter is told about the price: never the commission or the owner's share.
function renterPlan(plan: { oldEndDate: string; newEndDate: string; extraDays: number; rentalMinor: number; currency: string; newTotalDays: number }) {
  return {
    oldEndDate: plan.oldEndDate,
    newEndDate: plan.newEndDate,
    extraDays: plan.extraDays,
    amountMinor: plan.rentalMinor,
    currency: plan.currency,
    newTotalDays: plan.newTotalDays,
  };
}

export async function extensionRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/bookings/:id/extension-quote',
    { preHandler: requireUser, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = quoteSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const outcome = await quoteExtension(params.data.id, currentAccount(request).id, body.data.newEndDate);
      if (!outcome.ok) {
        // A problem with the dates is an answer, not an error: the screen shows the message.
        return outcome.reason === 'not_found' ? refusal(reply, outcome) : { ok: false, message: outcome.message };
      }
      return { ok: true, ...renterPlan(outcome.plan) };
    },
  );

  app.post(
    '/bookings/:id/extend',
    { preHandler: requireUser, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = extendSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const renterId = currentAccount(request).id;
      const provider = getPaymentProvider();

      if (!provider.asynchronous) {
        const outcome = await extendBookingNow({
          bookingId: params.data.id,
          renterId,
          newEndDate: body.data.newEndDate,
          provider,
        });
        if (!outcome.ok) {
          return refusal(reply, outcome);
        }
        return { status: 'paid', extension: renterPlan(outcome.plan) };
      }

      let started;
      try {
        started = await startAsyncExtension({
          bookingId: params.data.id,
          renterId,
          newEndDate: body.data.newEndDate,
          provider,
          ...(body.data.phone ? { phone: body.data.phone } : {}),
        });
      } catch (error) {
        if (error instanceof PaymentInputError) {
          return sendError(reply, 400, 'Bad Request', error.message);
        }
        request.log.error(error);
        return sendError(reply, 502, 'Bad Gateway', 'The payment service is not available right now. Please try again in a moment');
      }
      if (!started.ok) {
        return refusal(reply, started);
      }
      return {
        status: 'pending',
        extension: renterPlan(started.plan),
        payment: {
          reference: started.reference,
          checkoutUrl: started.checkoutUrl,
          testMode: provider.name.startsWith('test'),
          ...(provider.name === 'mpesa'
            ? { instructions: 'Check your phone and enter your M-Pesa PIN to approve the payment.' }
            : {}),
        },
      };
    },
  );

  app.get('/bookings/:id/extensions', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const booking = await getBookingItem(params.data.id);
    if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    const isRenter = booking.renterId === account.id;
    const provider = getPaymentProvider();

    const result = await pool.query<{
      id: string;
      oldEndDate: string;
      newEndDate: string;
      extraDays: number;
      rentalMinor: number;
      ownerShareMinor: number;
      currency: string;
      status: string;
      cancelReason: string | null;
      createdAt: Date;
      paidAt: Date | null;
      reference: string | null;
    }>(
      `SELECT e.id, to_char(e.old_end_date, 'YYYY-MM-DD') AS "oldEndDate",
              to_char(e.new_end_date, 'YYYY-MM-DD') AS "newEndDate", e.extra_days AS "extraDays",
              e.rental_minor AS "rentalMinor", e.owner_share_minor AS "ownerShareMinor", e.currency,
              e.status::text AS status, e.cancel_reason AS "cancelReason", e.created_at AS "createdAt",
              e.paid_at AS "paidAt",
              (SELECT a.provider_reference FROM payment_attempts a
               WHERE a.extension_id = e.id AND a.status = 'pending'
               ORDER BY a.created_at DESC LIMIT 1) AS reference
       FROM booking_extensions e WHERE e.booking_id = $1 ORDER BY e.created_at DESC LIMIT 50`,
      [booking.id],
    );
    return {
      items: result.rows.map((row) => ({
        id: row.id,
        oldEndDate: row.oldEndDate,
        newEndDate: row.newEndDate,
        extraDays: row.extraDays,
        amountMinor: isRenter ? row.rentalMinor : row.ownerShareMinor,
        currency: row.currency.trim(),
        status: row.status,
        cancelReason: row.cancelReason,
        createdAt: row.createdAt,
        paidAt: row.paidAt,
        ...(isRenter && row.status === 'pending_payment'
          ? { reference: row.reference, testMode: provider.name.startsWith('test') }
          : {}),
      })),
    };
  });
}

// File: backend/src/extensions/routes.ts
// END OF FILE