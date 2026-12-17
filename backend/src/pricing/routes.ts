// Project: Via Nostra
// File: backend/src/pricing/routes.ts
// Purpose: The web addresses for a car's long-rental discounts. Anyone can see what a car
//          offers (it is shown on the car's page); only the car's owner can change it. The
//          percentages are whole numbers up to 50, and the discount for 28 days or more can
//          never be smaller than the one for 7 days or more. A change applies to bookings
//          made afterwards, never to bookings that already exist.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';

const tiersSchema = z
  .strictObject({
    weeklyPercent: z.number().int().min(0).max(50),
    monthlyPercent: z.number().int().min(0).max(50),
  })
  .refine((tiers) => tiers.monthlyPercent >= tiers.weeklyPercent, {
    path: ['monthlyPercent'],
    message: 'must not be smaller than the discount for 7 days or more',
  });

export async function pricingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/cars/:id/long-stay', async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const found = await pool.query<{ weeklyPercent: number; monthlyPercent: number }>(
      `SELECT weekly_discount_percent AS "weeklyPercent", monthly_discount_percent AS "monthlyPercent"
       FROM cars WHERE id = $1 AND status <> 'retired'`,
      [params.data.id],
    );
    const tiers = found.rows[0];
    if (!tiers) {
      return sendError(reply, 404, 'Not Found', 'Car not found');
    }
    return tiers;
  });

  app.put('/cars/:id/long-stay', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const body = tiersSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const account = currentAccount(request);
    const updated = await pool.query(
      `UPDATE cars SET weekly_discount_percent = $3, monthly_discount_percent = $4, updated_at = now()
       WHERE id = $1 AND owner_id = $2 AND status <> 'retired'`,
      [params.data.id, account.id, body.data.weeklyPercent, body.data.monthlyPercent],
    );
    if ((updated.rowCount ?? 0) === 0) {
      return sendError(reply, 404, 'Not Found', 'Car not found');
    }
    await recordAudit({
      actorId: account.id,
      action: 'car.long_stay_changed',
      entityType: 'car',
      entityId: params.data.id,
      metadata: { weeklyPercent: body.data.weeklyPercent, monthlyPercent: body.data.monthlyPercent },
      ip: request.ip,
    });
    return body.data;
  });
}

// File: backend/src/pricing/routes.ts
// END OF FILE