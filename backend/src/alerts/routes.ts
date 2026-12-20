// Project: Via Nostra
// File: backend/src/alerts/routes.ts
// Purpose: The web addresses for availability alerts. A logged-in renter asks to be told when a
//          car that is taken on their dates becomes free (refused when the dates are already free,
//          when it is their own car, when the dates are in the past or do not suit the car, or when
//          they already wait for 10 alerts), lists their alerts, and removes one. Asking again
//          for the same dates puts a told alert back on the waiting list.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { nairobiToday } from '../late/fees.js';
import { isFreeNow } from './service.js';

const MAX_WAITING = 10;

const createSchema = z
  .strictObject({ startDate: z.iso.date(), endDate: z.iso.date() })
  .refine((body) => body.endDate > body.startDate, { path: ['endDate'], message: 'must be after the start date' });

export async function alertRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/cars/:id/alerts',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = createSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);

      const found = await pool.query<{ ownerId: string; minDays: number; maxDays: number }>(
        `SELECT owner_id AS "ownerId", min_rental_days AS "minDays", max_rental_days AS "maxDays"
         FROM cars WHERE id = $1 AND status = 'live'`,
        [params.data.id],
      );
      const car = found.rows[0];
      if (!car) {
        return sendError(reply, 404, 'Not Found', 'This car is not available');
      }
      if (car.ownerId === account.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot set an alert on your own car');
      }
      if (body.data.startDate < nairobiToday()) {
        return sendError(reply, 400, 'Bad Request', 'The pick-up date must not be in the past');
      }
      const days = Math.round((Date.parse(`${body.data.endDate}T00:00:00Z`) - Date.parse(`${body.data.startDate}T00:00:00Z`)) / 86_400_000);
      if (days < car.minDays || days > car.maxDays) {
        return sendError(reply, 400, 'Bad Request', `This car can be rented for ${car.minDays} to ${car.maxDays} days`);
      }
      if (await isFreeNow(params.data.id, body.data.startDate, body.data.endDate)) {
        return sendError(reply, 409, 'Conflict', 'This car is already free on those dates. You can book it now');
      }

      const waiting = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM availability_alerts
         WHERE user_id = $1 AND notified_at IS NULL AND start_date >= $2::date`,
        [account.id, nairobiToday()],
      );
      if ((waiting.rows[0]?.count ?? 0) >= MAX_WAITING) {
        return sendError(reply, 409, 'Conflict', `You already wait for ${MAX_WAITING} alerts. Remove one first`);
      }

      const saved = await pool.query<{ id: string; inserted: boolean }>(
        `INSERT INTO availability_alerts (user_id, car_id, start_date, end_date)
         VALUES ($1, $2, $3::date, $4::date)
         ON CONFLICT (user_id, car_id, start_date, end_date) DO UPDATE SET notified_at = NULL
         RETURNING id, (xmax = 0) AS inserted`,
        [account.id, params.data.id, body.data.startDate, body.data.endDate],
      );
      const alert = saved.rows[0];
      return reply.code(alert?.inserted ? 201 : 200).send({ id: alert?.id });
    },
  );

  app.get('/alerts', { preHandler: requireUser }, async (request) => {
    const result = await pool.query<{
      id: string;
      carId: string;
      carMake: string;
      carModel: string;
      startDate: string;
      endDate: string;
      notifiedAt: Date | null;
    }>(
      `SELECT a.id, a.car_id AS "carId", c.make AS "carMake", c.model AS "carModel",
              to_char(a.start_date, 'YYYY-MM-DD') AS "startDate",
              to_char(a.end_date, 'YYYY-MM-DD') AS "endDate", a.notified_at AS "notifiedAt"
       FROM availability_alerts a JOIN cars c ON c.id = a.car_id
       WHERE a.user_id = $1 AND a.start_date >= $2::date
       ORDER BY a.start_date, a.created_at`,
      [currentAccount(request).id, nairobiToday()],
    );
    return { items: result.rows };
  });

  app.delete('/alerts/:id', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const removed = await pool.query(`DELETE FROM availability_alerts WHERE id = $1 AND user_id = $2`, [
      params.data.id,
      currentAccount(request).id,
    ]);
    if ((removed.rowCount ?? 0) === 0) {
      return sendError(reply, 404, 'Not Found', 'Alert not found');
    }
    return reply.code(204).send();
  });
}

// File: backend/src/alerts/routes.ts
// END OF FILE