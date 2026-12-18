// Project: Via Nostra
// File: backend/src/late/routes.ts
// Purpose: The web addresses for late returns: the renter and the owner of a booking see how
//          late it is and what the late fee is so far, staff who can read bookings see the
//          same for any booking (the return form uses it) and a list of every overdue return
//          with how late each one is. These routes are registered by the staff booking
//          routes, so they sit under the same /api/v1 prefix.

import type { FastifyInstance } from 'fastify';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { getBookingItem } from '../bookings/repository.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { lateFeeInfo, nairobiToday } from './fees.js';

type OverdueRow = {
  id: string;
  carMake: string;
  carModel: string;
  plate: string;
  hubName: string;
  hubCity: string;
  renterName: string;
  renterEmail: string;
  endDate: string;
  status: string;
  dailyPriceMinor: number;
  depositMinor: number;
  currency: string;
};

export async function lateRoutes(app: FastifyInstance): Promise<void> {
  // The renter and the owner of a booking.
  app.get('/bookings/:id/late-fee', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const item = await getBookingItem(params.data.id);
    if (!item || (item.renterId !== account.id && item.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return { ...lateFeeInfo(item, nairobiToday()), endDate: item.endDate, currency: item.currency.trim(), status: item.status };
  });

  // Staff who can read bookings: the same, for any booking.
  app.get('/admin/bookings/:id/late-fee', { preHandler: requirePermission('bookings.read') }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const item = await getBookingItem(params.data.id);
    if (!item) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return { ...lateFeeInfo(item, nairobiToday()), endDate: item.endDate, currency: item.currency.trim(), status: item.status };
  });

  // Every car that should be back already, the longest overdue first.
  app.get('/admin/overdue', { preHandler: requirePermission('bookings.read') }, async () => {
    const today = nairobiToday();
    const result = await pool.query<OverdueRow>(
      `SELECT b.id, c.make AS "carMake", c.model AS "carModel", c.plate_number AS plate,
              h.name AS "hubName", h.city AS "hubCity", ru.full_name AS "renterName",
              ru.email AS "renterEmail", to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
              b.status::text AS status, b.daily_price_minor AS "dailyPriceMinor",
              b.deposit_minor AS "depositMinor", b.currency
       FROM bookings b
       JOIN cars c ON c.id = b.car_id
       JOIN hubs h ON h.id = b.hub_id
       JOIN users ru ON ru.id = b.renter_id
       WHERE b.status = 'in_progress' AND b.end_date < $1::date
       ORDER BY b.end_date, b.id
       LIMIT 200`,
      [today],
    );
    return {
      today,
      items: result.rows.map((row) => ({
        id: row.id,
        carMake: row.carMake,
        carModel: row.carModel,
        plate: row.plate,
        hubName: row.hubName,
        hubCity: row.hubCity,
        renterName: row.renterName,
        renterEmail: row.renterEmail,
        endDate: row.endDate,
        currency: row.currency.trim(),
        ...lateFeeInfo(row, today),
      })),
    };
  });
}

// File: backend/src/late/routes.ts
// END OF FILE