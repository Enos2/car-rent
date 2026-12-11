// Project: Via Nostra
// File: backend/src/cars/blocks.ts
// Purpose: The web addresses for blocked dates: an owner blocks a range of dates on one
//          of their cars (family use, servicing), sees the blocks that are still
//          current, and removes one. A block cannot be in the past, cannot cover days
//          that are already booked (or held while someone pays), and cannot be longer
//          than a year. It uses the same lock as booking a car, so a booking and a block
//          made at the same moment cannot both win.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { daysBetween, todayIso } from '../bookings/rules.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';

const MAX_ACTIVE_BLOCKS = 50;

const blockSchema = z
  .strictObject({
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    note: z.string().trim().max(200).optional(),
  })
  .refine((block) => block.endDate > block.startDate, {
    path: ['endDate'],
    message: 'must be after the start date',
  });

const blockParams = z.object({ id: z.uuid(), blockId: z.uuid() });

type Block = { id: string; startDate: string; endDate: string; note: string | null; createdAt: Date };

const BLOCK_COLUMNS = `
  k.id, to_char(k.start_date, 'YYYY-MM-DD') AS "startDate",
  to_char(k.end_date, 'YYYY-MM-DD') AS "endDate", k.note, k.created_at AS "createdAt"
`;

export async function carBlockRoutes(app: FastifyInstance): Promise<void> {
  app.get('/cars/:id/blocks', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const owned = await pool.query<{ ownerId: string }>(
      `SELECT owner_id AS "ownerId" FROM cars WHERE id = $1`,
      [params.data.id],
    );
    if (owned.rows[0]?.ownerId !== currentAccount(request).id) {
      return sendError(reply, 404, 'Not Found', 'Car not found');
    }
    const result = await pool.query<Block>(
      `SELECT ${BLOCK_COLUMNS} FROM car_blocks k
       WHERE k.car_id = $1 AND k.end_date >= current_date ORDER BY k.start_date`,
      [params.data.id],
    );
    return { items: result.rows };
  });

  app.post(
    '/cars/:id/blocks',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = blockSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      if (body.data.startDate < todayIso()) {
        return sendError(reply, 400, 'Bad Request', 'You cannot block dates in the past');
      }
      if (daysBetween(body.data.startDate, body.data.endDate) > 366) {
        return sendError(reply, 400, 'Bad Request', 'A block can be at most one year long');
      }

      const account = currentAccount(request);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // The same lock that booking a car takes, so the two cannot happen at once.
        const car = await client.query<{ ownerId: string; status: string }>(
          `SELECT owner_id AS "ownerId", status::text AS status FROM cars WHERE id = $1 FOR UPDATE`,
          [params.data.id],
        );
        const row = car.rows[0];
        if (!row || row.ownerId !== account.id) {
          await client.query('ROLLBACK');
          return sendError(reply, 404, 'Not Found', 'Car not found');
        }
        if (row.status === 'retired') {
          await client.query('ROLLBACK');
          return sendError(reply, 409, 'Conflict', 'This car was removed');
        }

        const count = await client.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM car_blocks WHERE car_id = $1 AND end_date >= current_date`,
          [params.data.id],
        );
        if ((count.rows[0]?.count ?? 0) >= MAX_ACTIVE_BLOCKS) {
          await client.query('ROLLBACK');
          return sendError(reply, 409, 'Conflict', `A car can have at most ${MAX_ACTIVE_BLOCKS} blocks. Remove an old one first`);
        }

        const clash = await client.query(
          `SELECT 1 FROM bookings b
           WHERE b.car_id = $1 AND b.start_date < $3::date AND $2::date < b.end_date
             AND (b.status IN ('confirmed', 'handed_over', 'in_progress')
                  OR (b.status = 'pending_payment' AND b.expires_at > now()))
           LIMIT 1`,
          [params.data.id, body.data.startDate, body.data.endDate],
        );
        if ((clash.rowCount ?? 0) > 0) {
          await client.query('ROLLBACK');
          return sendError(reply, 409, 'Conflict', 'A booking already covers some of those dates. Pick dates nobody has booked');
        }

        const inserted = await client.query<Block>(
          `INSERT INTO car_blocks AS k (car_id, start_date, end_date, note, created_by)
           VALUES ($1, $2, $3, $4, $5) RETURNING ${BLOCK_COLUMNS}`,
          [params.data.id, body.data.startDate, body.data.endDate, body.data.note || null, account.id],
        );
        await client.query('COMMIT');
        return reply.code(201).send({ block: inserted.rows[0] });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
  );

  app.delete('/cars/:id/blocks/:blockId', { preHandler: requireUser }, async (request, reply) => {
    const params = blockParams.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const removed = await pool.query(
      `DELETE FROM car_blocks k USING cars c
       WHERE k.id = $2 AND k.car_id = $1 AND c.id = k.car_id AND c.owner_id = $3`,
      [params.data.id, params.data.blockId, currentAccount(request).id],
    );
    if ((removed.rowCount ?? 0) === 0) {
      return sendError(reply, 404, 'Not Found', 'Block not found');
    }
    return { ok: true };
  });
}

// File: backend/src/cars/blocks.ts
// END OF FILE