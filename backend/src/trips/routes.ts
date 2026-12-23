// Project: Via Nostra
// File: backend/src/trips/routes.ts
// Purpose: A renter's trips of a year: every booking they paid for that starts in that year, with
//          what they paid, what was refunded and so what the trip really cost them (a late fee or
//          a damage deduction kept from the deposit, or a fee kept after a cancellation, is in
//          it), and a summary: trips, days, cancelled and still under way, and what they spent on
//          the trips that are finished or cancelled (the deposit of a trip that is still under way
//          is not spent yet). The same as a CSV file, handy for an expense claim. Only the renter's
//          own bookings, from the payment records.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { toCsv } from '../export/csv.js';
import type { CsvValue } from '../export/csv.js';
import { sendValidationError } from '../http.js';
import { nairobiToday } from '../late/fees.js';

const querySchema = z.object({ year: z.coerce.number().int().min(2020).max(2100).optional() });

export type Trip = {
  id: string;
  startDate: string;
  endDate: string;
  days: number;
  status: string;
  carMake: string;
  carModel: string;
  plate: string;
  hubCity: string;
  currency: string;
  paidMinor: number;
  refundedMinor: number;
  // What the trip cost: what was paid minus what was given back.
  costMinor: number;
  // Whether the cost is final: the trip is finished or cancelled.
  settled: boolean;
};

export type TripsSummary = {
  trips: number;
  days: number;
  cancelled: number;
  underWay: number;
  spent: Array<{ currency: string; amountMinor: number }>;
};

const SETTLED = ['completed', 'cancelled'];

const STATUS_TEXT: Record<string, string> = {
  completed: 'Completed',
  cancelled: 'Cancelled',
  in_progress: 'Under way',
  handed_over: 'Car handed over',
  confirmed: 'Booked',
};

export function summarizeTrips(items: Trip[]): TripsSummary {
  const taken = items.filter((item) => item.status !== 'cancelled');
  const spent = new Map<string, number>();
  for (const item of items) {
    if (item.settled) {
      spent.set(item.currency, (spent.get(item.currency) ?? 0) + item.costMinor);
    }
  }
  return {
    trips: taken.length,
    days: taken.reduce((sum, item) => sum + item.days, 0),
    cancelled: items.length - taken.length,
    underWay: items.filter((item) => !item.settled).length,
    spent: [...spent.entries()].map(([currency, amountMinor]) => ({ currency, amountMinor })),
  };
}

async function loadTrips(userId: string, year: number): Promise<Trip[]> {
  const result = await pool.query<{
    id: string;
    startDate: string;
    endDate: string;
    days: number;
    status: string;
    carMake: string;
    carModel: string;
    plate: string;
    hubCity: string;
    currency: string;
    paidMinor: number;
    refundedMinor: number;
  }>(
    `SELECT b.id, to_char(b.start_date, 'YYYY-MM-DD') AS "startDate", to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
            b.days::int AS days, b.status::text AS status, c.make AS "carMake", c.model AS "carModel",
            c.plate_number AS plate, h.city AS "hubCity", b.currency,
            COALESCE(sum(p.amount_minor) FILTER (WHERE p.kind = 'charge'), 0)::float8 AS "paidMinor",
            COALESCE(sum(p.amount_minor) FILTER (WHERE p.kind = 'refund'), 0)::float8 AS "refundedMinor"
     FROM bookings b
     JOIN cars c ON c.id = b.car_id
     JOIN hubs h ON h.id = b.hub_id
     LEFT JOIN payments p ON p.booking_id = b.id
     WHERE b.renter_id = $1 AND b.paid_at IS NOT NULL
       AND b.start_date >= ($2::text || '-01-01')::date AND b.start_date < ($3::text || '-01-01')::date
     GROUP BY b.id, c.make, c.model, c.plate_number, h.city
     ORDER BY b.start_date DESC, b.id`,
    [userId, String(year), String(year + 1)],
  );
  return result.rows.map((row) => ({
    ...row,
    currency: row.currency.trim(),
    costMinor: Math.max(0, row.paidMinor - row.refundedMinor),
    settled: SETTLED.includes(row.status),
  }));
}

export async function tripRoutes(app: FastifyInstance): Promise<void> {
  app.get('/account/trips', { preHandler: requireUser }, async (request, reply) => {
    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const account = currentAccount(request);
    const year = query.data.year ?? Number(nairobiToday().slice(0, 4));

    const [items, years] = await Promise.all([
      loadTrips(account.id, year),
      pool.query<{ year: number }>(
        `SELECT DISTINCT EXTRACT(YEAR FROM start_date)::int AS year
         FROM bookings WHERE renter_id = $1 AND paid_at IS NOT NULL ORDER BY 1 DESC`,
        [account.id],
      ),
    ]);
    return { year, years: years.rows.map((row) => row.year), summary: summarizeTrips(items), items };
  });

  // The same trips as a spreadsheet. The cost of a trip that is still under way is left empty,
  // because its deposit is still held and the cost is not final.
  app.get('/account/trips.csv', { preHandler: requireUser }, async (request, reply) => {
    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const year = query.data.year ?? Number(nairobiToday().slice(0, 4));
    const items = await loadTrips(currentAccount(request).id, year);

    const rows: CsvValue[][] = [['Date', 'Return date', 'Car', 'Plate', 'City', 'Days', 'Status', 'Paid', 'Refunded', 'Cost', 'Currency']];
    for (const trip of items) {
      rows.push([
        trip.startDate,
        trip.endDate,
        `${trip.carMake} ${trip.carModel}`,
        trip.plate,
        trip.hubCity,
        trip.days,
        STATUS_TEXT[trip.status] ?? trip.status,
        trip.paidMinor / 100,
        trip.refundedMinor / 100,
        trip.settled ? trip.costMinor / 100 : null,
        trip.currency,
      ]);
    }
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="via-nostra-trips-${year}.csv"`)
      .header('Cache-Control', 'private, no-store')
      .send(toCsv(rows));
  });
}

// File: backend/src/trips/routes.ts
// END OF FILE