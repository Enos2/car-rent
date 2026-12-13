// Project: Via Nostra
// File: backend/src/calendar/routes.ts
// Purpose: The web addresses for adding a booking to a calendar: the renter or the owner
//          downloads the calendar file while logged in (the website), or the app asks for
//          a private link that works for 5 minutes and opens it so the phone offers to add
//          it to its calendar. A file exists once the booking is paid and until it ends or
//          is cancelled.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { getBookingItem } from '../bookings/repository.js';
import type { BookingListItem } from '../bookings/repository.js';
import { getHub } from '../hubs/repository.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { buildBookingIcs } from './ics.js';
import { signCalendarToken, verifyCalendarToken } from './token.js';
import type { CalendarRole } from './token.js';

const ACTIVE_STATUSES = ['confirmed', 'handed_over', 'in_progress', 'completed'];
const tokenParams = z.object({ token: z.string().min(20).max(600) });

async function calendarFile(
  reply: FastifyReply,
  booking: BookingListItem,
  role: CalendarRole,
): Promise<FastifyReply> {
  const hub = await getHub(booking.hubId);
  const car = `${booking.carMake} ${booking.carModel}`;
  const where = hub ? `${hub.name}, ${hub.address}, ${hub.city}` : `${booking.hubName}, ${booking.hubCity}`;
  const reference = booking.id.slice(0, 8);

  const summary = role === 'renter' ? `Via Nostra rental: ${car}` : `Your ${car} is rented`;
  const description =
    role === 'renter'
      ? [
          `Collect the car at ${where} on ${booking.startDate}. Bring your ID.`,
          `Return it to the same hub by ${booking.endDate}.`,
          hub?.openingHours ? `Hub open ${hub.openingHours}.` : '',
          hub?.contactPhone ? `Hub phone: ${hub.contactPhone}.` : '',
          `Booking ${reference}.`,
        ]
      : [
          `${booking.renterName.split(' ')[0] ?? 'The renter'} collects your ${car} at ${where} on ${booking.startDate}.`,
          `It comes back by ${booking.endDate}.`,
          `Booking ${reference}.`,
        ];

  return reply
    .header('Content-Type', 'text/calendar; charset=utf-8')
    .header('Content-Disposition', 'attachment; filename="via-nostra-booking.ics"')
    .header('Cache-Control', 'private, no-store')
    .header('X-Content-Type-Options', 'nosniff')
    .send(
      buildBookingIcs({
        uid: `${booking.id}@vianostra`,
        summary,
        description: description.filter(Boolean).join('\n'),
        location: where,
        startDate: booking.startDate,
        endDate: booking.endDate,
        now: new Date(),
      }),
    );
}

export async function calendarRoutes(app: FastifyInstance): Promise<void> {
  // The booking's own people, logged in (used by the website).
  app.get('/bookings/:id/calendar.ics', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const booking = await getBookingItem(params.data.id);
    if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    if (!ACTIVE_STATUSES.includes(booking.status)) {
      return sendError(reply, 409, 'Conflict', 'The calendar file is available once the booking is paid');
    }
    return calendarFile(reply, booking, booking.renterId === account.id ? 'renter' : 'owner');
  });

  // The app asks for a private link that lasts 5 minutes.
  app.post(
    '/bookings/:id/calendar-link',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const account = currentAccount(request);
      const booking = await getBookingItem(params.data.id);
      if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (!ACTIVE_STATUSES.includes(booking.status)) {
        return sendError(reply, 409, 'Conflict', 'The calendar file is available once the booking is paid');
      }
      const role: CalendarRole = booking.renterId === account.id ? 'renter' : 'owner';
      return { path: `/calendar-files/${signCalendarToken(booking.id, role)}` };
    },
  );

  // Opening the private link needs no login: the link itself is the permission.
  app.get('/calendar-files/:token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const params = tokenParams.safeParse(request.params);
    const link = params.success ? verifyCalendarToken(params.data.token) : null;
    if (!link) {
      return sendError(reply, 404, 'Not Found', 'This link is not valid or has expired. Ask for a new one');
    }
    const booking = await getBookingItem(link.bookingId);
    if (!booking || !ACTIVE_STATUSES.includes(booking.status)) {
      return sendError(reply, 404, 'Not Found', 'This link is not valid or has expired. Ask for a new one');
    }
    return calendarFile(reply, booking, link.role);
  });
}

// File: backend/src/calendar/routes.ts
// END OF FILE