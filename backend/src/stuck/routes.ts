// Project: Via Nostra
// File: backend/src/stuck/routes.ts
// Purpose: The web address behind the staff "Stuck work" page: everything that has been waiting too
//          long right now (cars waiting for review, approved cars not brought to the hub,
//          payments that need checking, overdue returns), each with how long it has waited. A staff
//          member only gets the sections their rank allows; the others are null. People who are not
//          staff get nothing.

import type { FastifyInstance } from 'fastify';
import { currentAccount, requireUser } from '../auth/guards.js';
import { hasPermission, isStaff } from '../auth/permissions.js';
import { sendError } from '../http.js';
import { THRESHOLDS, carsAwaitingDropoff, carsWaitingReview, overdueReturns, paymentsNeedingReview } from './service.js';

export async function stuckRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/stuck', { preHandler: requireUser }, async (request, reply) => {
    const account = currentAccount(request);
    if (!isStaff(account.roles)) {
      return sendError(reply, 403, 'Forbidden', 'Only staff can see stuck work');
    }
    const canCars = hasPermission(account.roles, 'cars.review');
    const canMoney = hasPermission(account.roles, 'finance.read');
    const canBookings = hasPermission(account.roles, 'bookings.read');

    const [review, dropoff, payments, overdue] = await Promise.all([
      canCars ? carsWaitingReview(THRESHOLDS.reviewHours) : Promise.resolve(null),
      canCars ? carsAwaitingDropoff(THRESHOLDS.dropoffDays) : Promise.resolve(null),
      canMoney ? paymentsNeedingReview(THRESHOLDS.paymentHours) : Promise.resolve(null),
      canBookings ? overdueReturns(THRESHOLDS.overdueDays) : Promise.resolve(null),
    ]);

    return {
      carsWaitingReview: review?.map((car) => ({ ...car, hours: Math.floor(car.hours) })) ?? null,
      carsAwaitingDropoff: dropoff?.map((car) => ({ ...car, days: Math.floor(car.hours / 24) })) ?? null,
      paymentsToReview: payments?.map((item) => ({ ...item, hours: Math.floor(item.hours) })) ?? null,
      overdueReturns: overdue ?? null,
    };
  });
}

// File: backend/src/stuck/routes.ts
// END OF FILE