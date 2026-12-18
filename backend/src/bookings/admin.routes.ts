// Project: Via Nostra
// File: backend/src/bookings/admin.routes.ts
// Purpose: The staff tools for bookings: list and open bookings, the hub hand-over of a
//          car to a renter, the return of a car (with the deposit settlement: a damage
//          deduction needs a written reason, a car that comes back late is charged a
//          late-return fee from the deposit that staff may reduce or waive, with a reason,
//          but never raise, and the renter is told at once what was kept), and cancelling a
//          booking (never one the staff member is part of). Every action is audited. It also
//          registers the late-return routes.

import type { FastifyInstance } from 'fastify';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission } from '../auth/guards.js';
import { pool } from '../db.js';
import { mayWorkAtHub } from '../hubs/access.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { lateFeeInfo, nairobiToday } from '../late/fees.js';
import { lateRoutes } from '../late/routes.js';
import { notify } from '../notifications/service.js';
import { getPaymentProvider } from '../payments/provider.js';
import {
  cancelBooking,
  getBooking,
  getBookingItem,
  handoverBooking,
  listBookings,
  listPayments,
  returnBooking,
} from './repository.js';
import {
  adminBookingListSchema,
  cancelSchema,
  handoverSchema,
  returnSchema,
} from './schemas.js';

const MIN_DEDUCTION_REASON = 5;

function money(minor: number): string {
  return (minor / 100).toFixed(2);
}

export async function adminBookingRoutes(app: FastifyInstance): Promise<void> {
  // Late returns: what a rental owes for being late, and the list of overdue returns.
  await app.register(lateRoutes);

  app.get('/admin/bookings', { preHandler: requirePermission('bookings.read') }, async (request, reply) => {
    const query = adminBookingListSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await listBookings(query.data);
    return { items, total, limit: query.data.limit, offset: query.data.offset };
  });

  app.get('/admin/bookings/:id', { preHandler: requirePermission('bookings.read') }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const booking = await getBookingItem(params.data.id);
    if (!booking) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return { booking, payments: await listPayments(booking.id) };
  });

  app.post(
    '/admin/bookings/:id/handover',
    { preHandler: requirePermission('cars.inspect') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = handoverSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const actor = currentAccount(request);
      const booking = await getBooking(params.data.id);
      if (!booking) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (booking.renterId === actor.id || booking.ownerId === actor.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot handle your own booking');
      }
      if (!(await mayWorkAtHub(actor, booking.hubId))) {
        return sendError(reply, 403, 'Forbidden', 'You are not assigned to this booking\'s hub');
      }

      const outcome = await handoverBooking({
        bookingId: booking.id,
        staffId: actor.id,
        ...body.data,
      });
      if (!outcome) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (!outcome.ok) {
        switch (outcome.reason) {
          case 'too_early':
            return sendError(reply, 409, 'Conflict', 'The rental has not started yet');
          case 'renter_not_verified':
            return sendError(reply, 403, 'Forbidden', 'The renter is not verified');
          default:
            return sendError(reply, 409, 'Conflict', 'This booking is not ready for hand-over');
        }
      }
      await recordAudit({
        actorId: actor.id,
        action: 'booking.handed_over',
        entityType: 'booking',
        entityId: booking.id,
        metadata: { odometerKm: body.data.odometerKm, hubId: booking.hubId },
        ip: request.ip,
      });
      return { booking: outcome.booking };
    },
  );

  app.post(
    '/admin/bookings/:id/return',
    { preHandler: requirePermission('cars.inspect') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = returnSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const actor = currentAccount(request);
      const booking = await getBooking(params.data.id);
      if (!booking) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (booking.renterId === actor.id || booking.ownerId === actor.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot handle your own booking');
      }
      if (!(await mayWorkAtHub(actor, booking.hubId))) {
        return sendError(reply, 403, 'Forbidden', 'You are not assigned to this booking\'s hub');
      }

      // Money kept from a deposit for damage must always come with an explanation the renter can read.
      const damage = body.data.deductionMinor;
      const damageReason = (body.data.deductionReason ?? '').trim();
      if (damage > 0 && damageReason.length < MIN_DEDUCTION_REASON) {
        return sendError(reply, 400, 'Bad Request', 'Explain why part of the deposit is kept (at least 5 characters)');
      }

      // The late-return fee: kept in full unless staff reduce it, never more than has built up, and
      // together with any damage deduction never more than the deposit.
      const late = lateFeeInfo(booking, nairobiToday());
      const allowedLate = Math.max(0, Math.min(late.maxChargeMinor, booking.depositMinor - damage));
      const lateFee = body.data.lateFeeMinor ?? allowedLate;
      const lateNote = (body.data.lateFeeNote ?? '').trim();
      if (lateFee > allowedLate) {
        return sendError(
          reply,
          400,
          'Bad Request',
          allowedLate === 0
            ? 'There is no late fee to charge on this return'
            : `The late fee cannot be more than ${money(allowedLate)}`,
        );
      }
      if (lateFee < allowedLate && lateNote.length < MIN_DEDUCTION_REASON) {
        return sendError(reply, 400, 'Bad Request', 'Explain why the late fee is reduced or waived (at least 5 characters)');
      }

      // What the renter is shown about everything kept from the deposit.
      const parts: string[] = [];
      if (lateFee > 0) {
        parts.push(`Late return fee for ${late.lateDays} late ${late.lateDays === 1 ? 'day' : 'days'}`);
        if (lateFee < late.accruedMinor && lateNote) {
          parts.push(`fee reduced: ${lateNote}`);
        }
      }
      if (damage > 0) {
        parts.push(`Damage: ${damageReason}`);
      }
      const reason = parts.join('. ').slice(0, 500);
      const deduction = damage + lateFee;

      const outcome = await returnBooking({
        bookingId: booking.id,
        staffId: actor.id,
        provider: getPaymentProvider(),
        odometerKm: body.data.odometerKm,
        fuelLevelPercent: body.data.fuelLevelPercent,
        notes: body.data.notes,
        deductionMinor: deduction,
        ...(deduction > 0 ? { deductionReason: reason } : {}),
      });
      if (!outcome) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (!outcome.ok) {
        return outcome.reason === 'deduction_too_large'
          ? sendError(reply, 400, 'Bad Request', 'The deduction cannot be larger than the deposit')
          : sendError(reply, 409, 'Conflict', 'This booking is not waiting for its return');
      }
      if (lateFee > 0) {
        // Remember how much of what was kept was the late fee, for the receipt and the statement.
        await pool.query(`UPDATE bookings SET late_fee_minor = $2 WHERE id = $1`, [booking.id, lateFee]);
      }
      await recordAudit({
        actorId: actor.id,
        action: 'booking.returned',
        entityType: 'booking',
        entityId: booking.id,
        metadata: {
          odometerKm: body.data.odometerKm,
          deductionMinor: damage,
          deductionReason: body.data.deductionReason ?? null,
          lateDays: late.lateDays,
          lateFeeMinor: lateFee,
          lateFeeNote: lateNote || null,
        },
        ip: request.ip,
      });

      // Tell the renter straight away what was kept and how to dispute it.
      if (deduction > 0) {
        const item = await getBookingItem(booking.id);
        await notify({
          userId: booking.renterId,
          kind: 'booking',
          title: 'Part of your deposit was kept',
          body: `${money(deduction)} ${item?.currency.trim() ?? ''} was kept from your deposit${item ? ` for the ${item.carMake} ${item.carModel}` : ''}: ${reason}. If you disagree, open "Report a problem" on the booking within 14 days.`,
          link: `/bookings/${booking.id}`,
        });
      }
      return { booking: outcome.booking, depositRefundedMinor: outcome.refundMinor ?? 0 };
    },
  );

  app.post(
    '/admin/bookings/:id/cancel',
    { preHandler: requirePermission('bookings.manage') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = cancelSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const actor = currentAccount(request);

      // A staff cancellation always refunds in full, so staff must not use it on their own
      // booking, where the normal cancellation rules apply.
      const booking = await getBooking(params.data.id);
      if (!booking) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (booking.renterId === actor.id || booking.ownerId === actor.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot cancel your own booking as staff. Cancel it from your own bookings page');
      }

      const outcome = await cancelBooking({
        bookingId: params.data.id,
        by: 'staff',
        actorId: actor.id,
        reason: body.data.reason,
        provider: getPaymentProvider(),
      });
      if (!outcome) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (!outcome.ok) {
        return sendError(reply, 409, 'Conflict', 'Only unpaid or paid bookings that have not been handed over can be cancelled');
      }
      await recordAudit({
        actorId: actor.id,
        action: 'booking.cancelled_by_staff',
        entityType: 'booking',
        entityId: params.data.id,
        metadata: { reason: body.data.reason, refundMinor: outcome.refundMinor ?? 0 },
        ip: request.ip,
      });
      return { booking: outcome.booking, refundMinor: outcome.refundMinor ?? 0 };
    },
  );
}

// File: backend/src/bookings/admin.routes.ts
// END OF FILE