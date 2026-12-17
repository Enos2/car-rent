// Project: Via Nostra
// File: backend/src/promocodes/routes.ts
// Purpose: The web addresses for discount codes: a renter checks a code against a rental
//          and sees what it saves before booking (on top of the car's weekend price and
//          long-rental discount), and finance staff create codes, list them with how often
//          each was used, and switch them on or off. A percentage code can never be larger
//          than the smallest commission rate. Every change is audited.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { daysBetween } from '../bookings/rules.js';
import { config } from '../config.js';
import { pool } from '../db.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';
import { priceRental } from '../pricing/tiers.js';
import { evaluatePromo } from './evaluate.js';

// A discount comes out of the commission, so no percentage may exceed the smaller rate.
const MAX_PERCENT_BPS = Math.min(config.commissionBpsIndividual, config.commissionBpsCompany);

const checkSchema = z
  .strictObject({
    carId: z.uuid(),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    code: z.string().trim().min(1).max(30),
  })
  .refine((body) => body.endDate > body.startDate, { path: ['endDate'], message: 'must be after the start date' });

const createSchema = z
  .strictObject({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{4,20}$/, 'must be 4 to 20 letters or numbers'),
    description: z.string().trim().max(200).optional(),
    kind: z.enum(['percent', 'fixed']),
    percent: z.number().min(0.5).optional(),
    amountMinor: z.number().int().min(100).max(100_000_000).optional(),
    currency: z.string().trim().length(3).toUpperCase().optional(),
    startsOn: z.iso.date().optional(),
    expiresOn: z.iso.date(),
    maxUses: z.number().int().min(1).max(1_000_000).optional(),
    perUserLimit: z.number().int().min(1).max(100).default(1),
    minDays: z.number().int().min(1).max(365).default(1),
  })
  .refine(
    (v) => v.kind !== 'percent' || (v.percent !== undefined && v.amountMinor === undefined && v.currency === undefined),
    { path: ['percent'], message: 'A percentage code needs a percentage, and no fixed amount or currency' },
  )
  .refine(
    (v) => v.kind !== 'fixed' || (v.amountMinor !== undefined && v.currency !== undefined && v.percent === undefined),
    { path: ['amountMinor'], message: 'A fixed code needs an amount and a currency, and no percentage' },
  )
  .refine((v) => v.percent === undefined || Math.round(v.percent * 100) <= MAX_PERCENT_BPS, {
    path: ['percent'],
    message: `must be at most ${MAX_PERCENT_BPS / 100}%, the smallest commission Via Nostra takes`,
  })
  .refine((v) => v.amountMinor === undefined || v.amountMinor % 100 === 0, {
    path: ['amountMinor'],
    message: 'must be a whole number of currency units',
  })
  .refine((v) => !v.startsOn || v.expiresOn >= v.startsOn, {
    path: ['expiresOn'],
    message: 'must not be before the start date',
  });

const activeSchema = z.strictObject({ active: z.boolean() });

type ListRow = {
  id: string;
  code: string;
  description: string | null;
  kind: string;
  percentBps: number | null;
  amountMinor: number | null;
  currency: string | null;
  startsAt: Date;
  expiresAt: Date;
  maxUses: number | null;
  perUserLimit: number;
  minDays: number;
  active: boolean;
  used: number;
  givenMinor: number;
};

const COUNTED = `(
  b.status IN ('confirmed', 'handed_over', 'in_progress', 'completed')
  OR (b.status = 'pending_payment' AND b.expires_at > now())
)`;

export async function promoCodeRoutes(app: FastifyInstance): Promise<void> {
  // ----- For renters: what would this code save on this rental? -----

  app.post(
    '/promo-codes/check',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = checkSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const found = await pool.query<{
        currency: string;
        dailyPriceMinor: number;
        depositMinor: number;
        weeklyPercent: number;
        monthlyPercent: number;
        weekendPercent: number;
        accountType: string;
      }>(
        `SELECT c.currency, c.daily_price_minor AS "dailyPriceMinor", c.deposit_minor AS "depositMinor",
                c.weekly_discount_percent::int AS "weeklyPercent",
                c.monthly_discount_percent::int AS "monthlyPercent",
                c.weekend_adjust_percent::int AS "weekendPercent",
                u.account_type AS "accountType"
         FROM cars c JOIN users u ON u.id = c.owner_id
         WHERE c.id = $1 AND c.status = 'live'`,
        [body.data.carId],
      );
      const car = found.rows[0];
      if (!car) {
        return sendError(reply, 404, 'Not Found', 'This car is not available');
      }

      const days = daysBetween(body.data.startDate, body.data.endDate);
      const price = priceRental({
        dailyPriceMinor: car.dailyPriceMinor,
        days,
        depositMinor: car.depositMinor,
        commissionBps: car.accountType === 'company' ? config.commissionBpsCompany : config.commissionBpsIndividual,
        tiers: { weeklyPercent: car.weeklyPercent, monthlyPercent: car.monthlyPercent },
        startDate: body.data.startDate,
        weekendPercent: car.weekendPercent,
      });
      const result = await evaluatePromo((sql, params) => pool.query(sql, params), {
        code: body.data.code,
        userId: currentAccount(request).id,
        currency: car.currency.trim(),
        days,
        grossSubtotalMinor: price.subtotalMinor,
        commissionMinor: price.commissionMinor,
        lock: false,
      });
      if (!result.ok) {
        return { valid: false, message: result.message };
      }
      const subtotalMinor = price.subtotalMinor - result.discountMinor;
      return {
        valid: true,
        code: result.code,
        currency: car.currency.trim(),
        discountMinor: result.discountMinor,
        subtotalMinor,
        depositMinor: price.depositMinor,
        totalMinor: subtotalMinor + price.depositMinor,
      };
    },
  );

  // ----- For finance staff -----

  app.get('/admin/promo-codes', { preHandler: requirePermission('finance.read') }, async (request, reply) => {
    const query = paginationSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const result = await pool.query<ListRow>(
      `SELECT p.id, p.code, p.description, p.kind::text AS kind, p.percent_bps AS "percentBps",
              p.amount_minor AS "amountMinor", p.currency, p.starts_at AS "startsAt",
              p.expires_at AS "expiresAt", p.max_uses AS "maxUses",
              p.per_user_limit AS "perUserLimit", p.min_days AS "minDays", p.active,
              (SELECT count(*)::int FROM promo_redemptions r JOIN bookings b ON b.id = r.booking_id
               WHERE r.promo_id = p.id AND ${COUNTED}) AS used,
              (SELECT COALESCE(sum(r.discount_minor), 0)::float8
               FROM promo_redemptions r JOIN bookings b ON b.id = r.booking_id
               WHERE r.promo_id = p.id
                 AND b.status IN ('confirmed', 'handed_over', 'in_progress', 'completed')) AS "givenMinor"
       FROM promo_codes p ORDER BY p.created_at DESC LIMIT $1 OFFSET $2`,
      [query.data.limit, query.data.offset],
    );
    return {
      items: result.rows.map((row) => ({ ...row, currency: row.currency?.trim() ?? null })),
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.post('/admin/promo-codes', { preHandler: requirePermission('finance.manage') }, async (request, reply) => {
    const body = createSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const data = body.data;
    try {
      const inserted = await pool.query<{ id: string }>(
        `INSERT INTO promo_codes
           (code, description, kind, percent_bps, amount_minor, currency, starts_at, expires_at,
            max_uses, per_user_limit, min_days, created_by)
         VALUES ($1, $2, $3::promo_kind, $4, $5, $6,
                 COALESCE((($7::date)::timestamp) AT TIME ZONE 'Africa/Nairobi', now()),
                 ((($8::date + 1)::timestamp) AT TIME ZONE 'Africa/Nairobi'),
                 $9, $10, $11, $12)
         RETURNING id`,
        [
          data.code,
          data.description || null,
          data.kind,
          data.percent !== undefined ? Math.round(data.percent * 100) : null,
          data.amountMinor ?? null,
          data.currency ?? null,
          data.startsOn ?? null,
          data.expiresOn,
          data.maxUses ?? null,
          data.perUserLimit,
          data.minDays,
          currentAccount(request).id,
        ],
      );
      const id = inserted.rows[0]?.id;
      await recordAudit({
        actorId: currentAccount(request).id,
        action: 'promo_code.created',
        entityType: 'promo_code',
        entityId: id ?? data.code,
        metadata: { code: data.code, kind: data.kind, expiresOn: data.expiresOn },
        ip: request.ip,
      });
      return reply.code(201).send({ id, code: data.code });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return sendError(reply, 409, 'Conflict', 'A code with that name already exists');
      }
      if ((error as { code?: string }).code === '23514') {
        return sendError(reply, 400, 'Bad Request', 'The code\'s dates do not work: it must expire after it starts');
      }
      throw error;
    }
  });

  app.patch(
    '/admin/promo-codes/:id/active',
    { preHandler: requirePermission('finance.manage') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = activeSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const updated = await pool.query<{ code: string }>(
        `UPDATE promo_codes SET active = $2 WHERE id = $1 RETURNING code`,
        [params.data.id, body.data.active],
      );
      if (!updated.rows[0]) {
        return sendError(reply, 404, 'Not Found', 'Code not found');
      }
      await recordAudit({
        actorId: currentAccount(request).id,
        action: body.data.active ? 'promo_code.enabled' : 'promo_code.disabled',
        entityType: 'promo_code',
        entityId: params.data.id,
        metadata: { code: updated.rows[0].code },
        ip: request.ip,
      });
      return { ok: true };
    },
  );
}

// File: backend/src/promocodes/routes.ts
// END OF FILE