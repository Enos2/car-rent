// Project: Via Nostra
// File: backend/src/insights/routes.ts
// Purpose: Two things for owners. Their insights: what they earned and how many rentals they
//          had in each of the last months, the totals, and for each car its rentals, its
//          earnings and how busy it was over the last 90 days (earnings are what the owner
//          actually received, counted when the renter confirmed receiving the car; months
//          run on Nairobi time). And a price guide: what similar live cars charge per day,
//          widening from the same make and model until at least 3 cars match.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { sendError, sendValidationError } from '../http.js';
import { lastMonths } from './months.js';

const querySchema = z.object({
  months: z.coerce.number().int().min(1).max(12).default(6),
  currency: z.string().trim().length(3).toUpperCase().optional(),
});

const guideQuery = z.object({
  make: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(60).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  currency: z.string().trim().length(3).toUpperCase().default('KES'),
});

const TODAY = `(now() AT TIME ZONE 'Africa/Nairobi')::date`;
const WINDOW_DAYS = 90;
const ENOUGH = 3;

type GuideScope = 'same_model_city' | 'same_model' | 'same_make_city' | 'same_make' | 'same_city' | 'all';

type Stats = { count: number; min: number | null; max: number | null; median: number | null };

// The prices of the live cars that can be rented now, in one currency, narrowed by the
// extra conditions.
async function priceStats(currency: string, extra: string[], values: unknown[]): Promise<Stats> {
  const result = await pool.query<Stats>(
    `SELECT count(*)::int AS count, min(c.daily_price_minor)::int AS min, max(c.daily_price_minor)::int AS max,
            (percentile_cont(0.5) WITHIN GROUP (ORDER BY c.daily_price_minor))::float8 AS median
     FROM cars c
     JOIN hubs h ON h.id = c.hub_id
     JOIN users u ON u.id = c.owner_id
     WHERE c.status = 'live' AND h.is_active = true AND u.is_active = true
       AND u.verification_status = 'verified' AND c.currency = $1
       ${extra.map((condition) => `AND ${condition}`).join(' ')}`,
    [currency, ...values],
  );
  return result.rows[0] ?? { count: 0, min: null, max: null, median: null };
}

export async function insightRoutes(app: FastifyInstance): Promise<void> {
  app.get('/owner/insights', { preHandler: requireUser }, async (request, reply) => {
    const account = currentAccount(request);
    if (!account.roles.includes('owner')) {
      return sendError(reply, 403, 'Forbidden', 'Only owner accounts have insights');
    }
    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }

    // The currencies this owner has earned in, the busiest first.
    const used = await pool.query<{ currency: string }>(
      `SELECT currency FROM bookings WHERE owner_id = $1 AND paid_at IS NOT NULL
       GROUP BY currency ORDER BY count(*) DESC`,
      [account.id],
    );
    const currencies = used.rows.map((row) => row.currency.trim());
    const currency = query.data.currency ?? currencies[0] ?? 'KES';

    const months = lastMonths(query.data.months);
    const first = months[0] ?? '';

    const [earned, booked, cars] = await Promise.all([
      pool.query<{ month: string; amount: number }>(
        `SELECT to_char(e.created_at AT TIME ZONE 'Africa/Nairobi', 'YYYY-MM') AS month,
                (-SUM(e.amount_minor))::float8 AS amount
         FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id
         WHERE e.user_id = $1 AND e.account::text = 'owner_payable' AND e.currency = $2
           AND e.amount_minor < 0 AND t.kind::text <> 'payout_rejected'
           AND e.created_at >= ((($3::text || '-01')::date)::timestamp AT TIME ZONE 'Africa/Nairobi')
         GROUP BY 1`,
        [account.id, currency, first],
      ),
      pool.query<{ month: string; count: number }>(
        `SELECT to_char(paid_at AT TIME ZONE 'Africa/Nairobi', 'YYYY-MM') AS month, count(*)::int AS count
         FROM bookings
         WHERE owner_id = $1 AND currency = $2 AND paid_at IS NOT NULL AND status <> 'cancelled'
           AND paid_at >= ((($3::text || '-01')::date)::timestamp AT TIME ZONE 'Africa/Nairobi')
         GROUP BY 1`,
        [account.id, currency, first],
      ),
      pool.query<{
        id: string;
        make: string;
        model: string;
        plate: string;
        status: string;
        bookings: number;
        earnedMinor: number;
        rentedDays: number;
      }>(
        `SELECT c.id, c.make, c.model, c.plate_number AS plate, c.status::text AS status,
                (count(b.id) FILTER (WHERE b.paid_at IS NOT NULL AND b.status <> 'cancelled'
                                       AND b.currency = $2))::int AS bookings,
                COALESCE(sum(b.owner_share_minor) FILTER (WHERE b.receipt_confirmed_at IS NOT NULL
                                       AND b.status <> 'cancelled' AND b.currency = $2), 0)::float8 AS "earnedMinor",
                COALESCE(sum(GREATEST(0, LEAST(b.end_date, ${TODAY} + 1) - GREATEST(b.start_date, ${TODAY} - ${WINDOW_DAYS - 1})))
                         FILTER (WHERE b.status IN ('confirmed', 'handed_over', 'in_progress', 'completed')), 0)::int AS "rentedDays"
         FROM cars c LEFT JOIN bookings b ON b.car_id = c.id
         WHERE c.owner_id = $1 AND c.status <> 'retired'
         GROUP BY c.id
         ORDER BY "earnedMinor" DESC, c.make, c.model`,
        [account.id, currency],
      ),
    ]);

    const earnedByMonth = new Map(earned.rows.map((row) => [row.month, row.amount]));
    const bookedByMonth = new Map(booked.rows.map((row) => [row.month, row.count]));
    const series = months.map((month) => ({
      month,
      earnedMinor: earnedByMonth.get(month) ?? 0,
      bookings: bookedByMonth.get(month) ?? 0,
    }));

    return {
      currency,
      currencies,
      windowDays: WINDOW_DAYS,
      months: series,
      totals: {
        earnedMinor: series.reduce((sum, row) => sum + row.earnedMinor, 0),
        bookings: series.reduce((sum, row) => sum + row.bookings, 0),
      },
      cars: cars.rows.map((car) => ({
        ...car,
        occupancyPercent: Math.min(100, Math.round((car.rentedDays / WINDOW_DAYS) * 100)),
      })),
    };
  });

  // What do similar cars charge per day? Starts with the same make and model and widens until
  // at least 3 cars match, so a rare car still gets a useful answer.
  app.get('/owner/price-guide', { preHandler: requireUser }, async (request, reply) => {
    if (!currentAccount(request).roles.includes('owner')) {
      return sendError(reply, 403, 'Forbidden', 'Only owner accounts have the price guide');
    }
    const query = guideQuery.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { make, model, city, currency } = query.data;

    // From the closest match to the widest.
    const steps: Array<{ scope: GuideScope; extra: string[]; values: unknown[] }> = [];
    if (model && city) {
      steps.push({
        scope: 'same_model_city',
        extra: ['lower(c.make) = lower($2)', 'lower(c.model) = lower($3)', 'lower(h.city) = lower($4)'],
        values: [make, model, city],
      });
    }
    if (model) {
      steps.push({ scope: 'same_model', extra: ['lower(c.make) = lower($2)', 'lower(c.model) = lower($3)'], values: [make, model] });
    }
    if (city) {
      steps.push({ scope: 'same_make_city', extra: ['lower(c.make) = lower($2)', 'lower(h.city) = lower($3)'], values: [make, city] });
    }
    steps.push({ scope: 'same_make', extra: ['lower(c.make) = lower($2)'], values: [make] });
    if (city) {
      steps.push({ scope: 'same_city', extra: ['lower(h.city) = lower($2)'], values: [city] });
    }

    let chosen: { scope: GuideScope | 'few' | 'none'; stats: Stats } | null = null;
    for (const step of steps) {
      const stats = await priceStats(currency, step.extra, step.values);
      if (stats.count >= ENOUGH) {
        chosen = { scope: step.scope, stats };
        break;
      }
    }
    if (!chosen) {
      const all = await priceStats(currency, [], []);
      chosen = all.count >= ENOUGH ? { scope: 'all', stats: all } : { scope: all.count > 0 ? 'few' : 'none', stats: all };
    }

    const { scope, stats } = chosen;
    return {
      currency,
      scope,
      count: stats.count,
      minMinor: stats.min,
      medianMinor: stats.median === null ? null : Math.round(stats.median),
      maxMinor: stats.max,
      // A typical price in whole currency units, the sort of number an owner would type.
      suggestedMinor: stats.median === null ? null : Math.round(stats.median / 100) * 100,
    };
  });
}

// File: backend/src/insights/routes.ts
// END OF FILE