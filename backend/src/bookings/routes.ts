// Project: Via Nostra
// File: backend/src/bookings/routes.ts
// Purpose: The web addresses renters and owners use for bookings: see a car's blocked
//          dates, book a car (with an optional discount code), pay (at once, or with
//          M-Pesa and similar providers by starting a payment and waiting for the
//          provider to confirm it), confirm that the car was received, cancel, and list
//          or open their bookings. Renters never see the commission amounts. The other
//          person is notified when a booking is paid, confirmed or cancelled.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { config } from '../config.js';
import { getHub } from '../hubs/repository.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { notify } from '../notifications/service.js';
import { getLatestAttempt, startAsyncPayment } from '../payments/attempts.js';
import { PaymentInputError } from '../payments/errors.js';
import { getPaymentProvider } from '../payments/provider.js';
import {
  cancelBooking,
  confirmReceipt,
  createBooking,
  getBookingItem,
  listBlockedRanges,
  listBookings,
  payBooking,
} from './repository.js';
import type { BookingListItem, CreateOutcome } from './repository.js';
import { MAX_ADVANCE_DAYS, addDaysIso, todayIso } from './rules.js';
import { bookingListSchema, cancelSchema, createBookingSchema } from './schemas.js';

// The phone a renter pays from (for M-Pesa). The provider checks it properly.
const payBodySchema = z.strictObject({ phone: z.string().trim().max(20).optional() });

// An optional discount code, sent beside the dates.
const promoCodeSchema = z.string().trim().max(30).optional();

function createFailure(
  reply: FastifyReply,
  outcome: Extract<CreateOutcome, { ok: false }>,
): FastifyReply {
  switch (outcome.reason) {
    case 'not_bookable':
      return sendError(reply, 404, 'Not Found', 'This car is not available for booking');
    case 'own_car':
      return sendError(reply, 403, 'Forbidden', 'You cannot book your own car');
    case 'days_out_of_range':
      return sendError(
        reply,
        400,
        'Bad Request',
        `This car can be rented for ${outcome.minDays} to ${outcome.maxDays} days`,
      );
    case 'dates_taken':
      return sendError(reply, 409, 'Conflict', 'The car is not available on those dates');
    case 'too_large':
      return sendError(reply, 400, 'Bad Request', 'The total amount is too large');
    case 'promo_invalid':
      return sendError(reply, 400, 'Bad Request', outcome.message ?? 'This discount code cannot be used');
  }
}

// What a renter may see: everything except Via Nostra's commission.
function renterView<
  T extends { commissionBps: number; commissionMinor: number; ownerShareMinor: number },
>(booking: T) {
  const { commissionBps, commissionMinor, ownerShareMinor, ...rest } = booking;
  return rest;
}

// What an owner may see: the renter's first name only, no email.
function ownerView(item: BookingListItem) {
  const { renterName, renterEmail, ...rest } = item;
  return { ...rest, renterFirstName: renterName.split(' ')[0] ?? '' };
}

export async function bookingRoutes(app: FastifyInstance): Promise<void> {
  // Public: the dates when a car is already taken.
  app.get('/cars/:id/availability', async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    return { blocked: await listBlockedRanges(params.data.id) };
  });

  app.post(
    '/bookings',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const account = currentAccount(request);
      if (!account.roles.includes('renter')) {
        return sendError(reply, 403, 'Forbidden', 'Only renter accounts can book cars');
      }
      if (account.verificationStatus !== 'verified') {
        return sendError(reply, 403, 'Forbidden', 'Your account must be verified before you can book a car');
      }

      // The discount code travels beside the dates but is checked on its own.
      const { promoCode: rawPromo, ...rest } = (request.body ?? {}) as Record<string, unknown>;
      const promo = promoCodeSchema.safeParse(rawPromo);
      if (!promo.success) {
        return sendValidationError(reply, promo.error);
      }
      const body = createBookingSchema.safeParse(rest);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }

      const today = todayIso();
      if (body.data.startDate < today) {
        return sendError(reply, 400, 'Bad Request', 'The start date cannot be in the past');
      }
      if (body.data.startDate > addDaysIso(today, MAX_ADVANCE_DAYS)) {
        return sendError(reply, 400, 'Bad Request', `Bookings open at most ${MAX_ADVANCE_DAYS} days ahead`);
      }
      if (body.data.endDate <= body.data.startDate) {
        return sendError(reply, 400, 'Bad Request', 'The end date must be after the start date');
      }

      const outcome = await createBooking({
        carId: body.data.carId,
        renterId: account.id,
        startDate: body.data.startDate,
        endDate: body.data.endDate,
        holdMinutes: config.bookingHoldMinutes,
        commissionBps: (accountType) =>
          accountType === 'company' ? config.commissionBpsCompany : config.commissionBpsIndividual,
        ...(promo.data ? { promoCode: promo.data } : {}),
      });
      if (!outcome.ok) {
        return createFailure(reply, outcome);
      }
      return reply.code(201).send({
        booking: renterView(outcome.booking),
        payment: {
          provider: getPaymentProvider().name,
          amountDueMinor: outcome.booking.subtotalMinor + outcome.booking.depositMinor,
          currency: outcome.booking.currency,
          payBefore: outcome.booking.expiresAt,
        },
      });
    },
  );

  app.get('/bookings/mine', { preHandler: requireUser }, async (request, reply) => {
    const query = bookingListSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await listBookings({
      renterId: currentAccount(request).id,
      ...query.data,
    });
    return {
      items: items.map(renterView),
      total,
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.get('/bookings/owner', { preHandler: requireUser }, async (request, reply) => {
    const query = bookingListSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await listBookings({
      ownerId: currentAccount(request).id,
      ...query.data,
    });
    return { items: items.map(ownerView), total, limit: query.data.limit, offset: query.data.offset };
  });

  app.get('/bookings/:id', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const item = await getBookingItem(params.data.id);
    if (!item || (item.renterId !== account.id && item.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    const isRenter = item.renterId === account.id;
    const hub = await getHub(item.hubId);
    const attempt = isRenter ? await getLatestAttempt(item.id) : null;
    return {
      booking: isRenter ? renterView(item) : ownerView(item),
      hub: hub && {
        id: hub.id,
        name: hub.name,
        city: hub.city,
        address: hub.address,
        openingHours: hub.openingHours,
        contactPhone: hub.contactPhone,
      },
      payment: { provider: getPaymentProvider().name },
      paymentAttempt: attempt && {
        reference: attempt.reference,
        status: attempt.status,
        amountMinor: attempt.amountMinor,
        currency: attempt.currency,
        failureReason: attempt.failureReason,
        createdAt: attempt.createdAt,
        testMode: attempt.provider.startsWith('test'),
      },
    };
  });

  app.post(
    '/bookings/:id/pay',
    { preHandler: requireUser, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = payBodySchema.safeParse(request.body ?? {});
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      const provider = getPaymentProvider();
      const phone = body.data.phone;

      // A provider that confirms later: start the payment and wait for its message.
      if (provider.asynchronous) {
        let started;
        try {
          started = await startAsyncPayment({
            bookingId: params.data.id,
            renterId: account.id,
            provider,
            ...(phone ? { phone } : {}),
          });
        } catch (error) {
          if (error instanceof PaymentInputError) {
            return sendError(reply, 400, 'Bad Request', error.message);
          }
          request.log.error(error);
          return sendError(
            reply,
            502,
            'Bad Gateway',
            'The payment service is not available right now. Please try again in a moment',
          );
        }
        if (!started) {
          return sendError(reply, 404, 'Not Found', 'Booking not found');
        }
        if (!started.ok) {
          return started.reason === 'expired'
            ? sendError(reply, 409, 'Conflict', 'The payment window has expired. Please book again')
            : sendError(reply, 409, 'Conflict', 'This booking cannot be paid');
        }
        const item = await getBookingItem(params.data.id);
        return {
          booking: item ? renterView(item) : null,
          payment: {
            status: 'pending',
            reference: started.attempt.reference,
            amountMinor: started.attempt.amountMinor,
            currency: started.attempt.currency,
            checkoutUrl: started.attempt.checkoutUrl,
            payBefore: started.expiresAt,
            testMode: provider.name.startsWith('test'),
            ...(provider.name === 'mpesa'
              ? { instructions: 'Check your phone and enter your M-Pesa PIN to approve the payment.' }
              : {}),
          },
        };
      }

      // A provider that confirms at once.
      const outcome = await payBooking({
        bookingId: params.data.id,
        renterId: account.id,
        provider,
      });
      if (!outcome) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (!outcome.ok) {
        return outcome.reason === 'expired'
          ? sendError(reply, 409, 'Conflict', 'The payment window has expired. Please book again')
          : sendError(reply, 409, 'Conflict', 'This booking cannot be paid');
      }

      await notify({
        userId: outcome.booking.ownerId,
        kind: 'booking',
        title: 'New booking for your car',
        body: `A renter booked your car from ${outcome.booking.startDate} to ${outcome.booking.endDate}. They collect it at the hub.`,
        link: '/owner/bookings',
      });
      return { booking: renterView(outcome.booking), payment: { status: 'succeeded' } };
    },
  );

  app.post('/bookings/:id/confirm-receipt', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const outcome = await confirmReceipt({
      bookingId: params.data.id,
      renterId: currentAccount(request).id,
    });
    if (!outcome) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    if (!outcome.ok) {
      return sendError(reply, 409, 'Conflict', 'The car has not been handed over to you yet');
    }

    await notify({
      userId: outcome.booking.ownerId,
      kind: 'booking',
      title: 'The renter confirmed receipt',
      body: 'Your share of the rental was released. You can withdraw it from the payouts page, and your earnings statement is ready.',
      link: '/owner/payouts',
    });
    return { booking: renterView(outcome.booking) };
  });

  app.post('/bookings/:id/cancel', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const body = cancelSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const account = currentAccount(request);
    const item = await getBookingItem(params.data.id);
    if (!item || (item.renterId !== account.id && item.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }

    const isRenter = item.renterId === account.id;
    const outcome = await cancelBooking({
      bookingId: item.id,
      by: isRenter ? 'renter' : 'owner',
      actorId: account.id,
      reason: body.data.reason,
      provider: getPaymentProvider(),
    });
    if (!outcome) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    if (!outcome.ok) {
      return sendError(
        reply,
        409,
        'Conflict',
        'This booking can no longer be cancelled here. Contact support',
      );
    }

    if (isRenter && outcome.booking.paidAt !== null) {
      await notify({
        userId: item.ownerId,
        kind: 'booking',
        title: 'A booking was cancelled',
        body: `${item.carMake} ${item.carModel}: the renter cancelled. ${body.data.reason}`,
        link: '/owner/bookings',
      });
    }
    if (!isRenter) {
      await notify({
        userId: item.renterId,
        kind: 'booking',
        title: 'The owner cancelled your booking',
        body: `${item.carMake} ${item.carModel}: ${body.data.reason}. You are refunded in full.`,
        link: `/bookings/${item.id}`,
      });
    }
    return {
      booking: isRenter ? renterView(outcome.booking) : outcome.booking,
      refundMinor: outcome.refundMinor ?? 0,
    };
  });
}

// File: backend/src/bookings/routes.ts
// END OF FILE