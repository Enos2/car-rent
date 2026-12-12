// Project: Via Nostra
// File: backend/src/statements/monthly.ts
// Purpose: Works out an owner's statement for one month in one currency, straight from
//          the ledger: the balance at the start of the month, what was earned (each
//          rental, with the full commission Via Nostra kept, before any discount code it
//          paid for), what was set aside for payouts, what came back from rejected
//          payouts, the balance at the end of the month, and the month's payouts with
//          their M-Pesa codes. Months run on Nairobi time.

import { pool } from '../db.js';

export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

// This month, as YYYY-MM, in Nairobi (UTC+3).
export function currentMonth(): string {
  return new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 7);
}

export type StatementBooking = {
  bookingId: string;
  car: string;
  startDate: string;
  endDate: string;
  earnedMinor: number;
  commissionMinor: number;
};

export type StatementPayout = {
  id: string;
  requestedAt: Date;
  amountMinor: number;
  status: string;
  code: string | null;
  destination: string;
};

export type MonthlyStatement = {
  month: string;
  currency: string;
  ownerName: string;
  generatedAt: Date;
  openingMinor: number;
  earnedMinor: number;
  requestedMinor: number;
  returnedMinor: number;
  closingMinor: number;
  bookings: StatementBooking[];
  payouts: StatementPayout[];
};

// $1 is the month (2026-12), $2 the owner and $3 the currency in every query below.
const BOUNDS = `
  WITH bounds AS (
    SELECT (($1::text || '-01')::date)::timestamp AT TIME ZONE 'Africa/Nairobi' AS s,
           ((($1::text || '-01')::date + interval '1 month')::timestamp) AT TIME ZONE 'Africa/Nairobi' AS e
  )
`;

const IN_MONTH = `e.created_at >= bounds.s AND e.created_at < bounds.e`;

export async function getMonthlyStatement(
  ownerId: string,
  month: string,
  currency: string,
): Promise<MonthlyStatement> {
  const params = [month, ownerId, currency];

  const [totals, bookings, payouts, owner] = await Promise.all([
    pool.query<{ opening: number; earned: number; returned: number; requested: number; closing: number }>(
      `${BOUNDS}
       SELECT
         COALESCE(-SUM(e.amount_minor) FILTER (WHERE e.created_at < bounds.s), 0)::int AS opening,
         COALESCE(-SUM(e.amount_minor) FILTER (WHERE ${IN_MONTH} AND e.amount_minor < 0
                                                 AND t.kind::text <> 'payout_rejected'), 0)::int AS earned,
         COALESCE(-SUM(e.amount_minor) FILTER (WHERE ${IN_MONTH} AND e.amount_minor < 0
                                                 AND t.kind::text = 'payout_rejected'), 0)::int AS returned,
         COALESCE(SUM(e.amount_minor) FILTER (WHERE ${IN_MONTH} AND e.amount_minor > 0), 0)::int AS requested,
         COALESCE(-SUM(e.amount_minor) FILTER (WHERE e.created_at < bounds.e), 0)::int AS closing
       FROM ledger_entries e
       JOIN ledger_transactions t ON t.id = e.transaction_id
       CROSS JOIN bounds
       WHERE e.user_id = $2 AND e.account::text = 'owner_payable' AND e.currency = $3`,
      params,
    ),
    pool.query<StatementBooking>(
      `${BOUNDS}
       SELECT t.booking_id AS "bookingId", c.make || ' ' || c.model AS car,
              to_char(b.start_date, 'YYYY-MM-DD') AS "startDate",
              to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
              (-SUM(e.amount_minor))::int AS "earnedMinor",
              (b.commission_minor + b.discount_minor) AS "commissionMinor"
       FROM ledger_entries e
       JOIN ledger_transactions t ON t.id = e.transaction_id
       JOIN bookings b ON b.id = t.booking_id
       JOIN cars c ON c.id = b.car_id
       CROSS JOIN bounds
       WHERE e.user_id = $2 AND e.account::text = 'owner_payable' AND e.currency = $3
         AND e.amount_minor < 0 AND t.kind::text <> 'payout_rejected' AND ${IN_MONTH}
       GROUP BY t.booking_id, c.make, c.model, b.start_date, b.end_date, b.commission_minor, b.discount_minor
       ORDER BY min(e.created_at)`,
      params,
    ),
    pool.query<StatementPayout>(
      `${BOUNDS}
       SELECT p.id, p.created_at AS "requestedAt", p.amount_minor AS "amountMinor",
              p.status::text AS status,
              CASE WHEN p.status::text = 'paid' THEN p.provider_reference END AS code,
              p.destination
       FROM payouts p CROSS JOIN bounds
       WHERE p.owner_id = $2 AND p.currency = $3
         AND p.created_at >= bounds.s AND p.created_at < bounds.e
       ORDER BY p.created_at`,
      params,
    ),
    pool.query<{ name: string }>(`SELECT COALESCE(company_name, full_name) AS name FROM users WHERE id = $1`, [ownerId]),
  ]);

  const row = totals.rows[0] ?? { opening: 0, earned: 0, returned: 0, requested: 0, closing: 0 };
  return {
    month,
    currency,
    ownerName: owner.rows[0]?.name ?? '',
    generatedAt: new Date(),
    openingMinor: row.opening,
    earnedMinor: row.earned,
    requestedMinor: row.requested,
    returnedMinor: row.returned,
    closingMinor: row.closing,
    bookings: bookings.rows,
    payouts: payouts.rows,
  };
}

// File: backend/src/statements/monthly.ts
// END OF FILE