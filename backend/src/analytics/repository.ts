// Project: Via Nostra
// File: backend/src/analytics/repository.ts
// Purpose: The numbers behind the staff analytics page (bookings, new users, cars,
//          the busiest hubs and, for finance staff, the money) and the rows of the CSV
//          exports (ledger, payouts, bookings, and payments with their M-Pesa codes).
//          Exports never include names, emails, phone numbers or bank details.

import { pool } from '../db.js';
import type { CsvCell } from '../exports/csv.js';

// The first day of the period, counting today as the last day.
const SINCE = `(current_date - ($1::int - 1))`;

export type Analytics = {
  days: number;
  bookings: { created: number; paid: number; completed: number; cancelled: number; expired: number };
  byDay: Array<{ day: string; count: number }>;
  users: { newUsers: number; total: number; verified: number };
  carsByStatus: Array<{ status: string; count: number }>;
  topHubs: Array<{ id: string; name: string; city: string; bookings: number }>;
  money?: Array<{
    currency: string;
    bookedMinor: number;
    bookings: number;
    commissionMinor: number;
    refundedMinor: number;
    paidOutMinor: number;
  }>;
};

type MoneyRow = Required<Analytics>['money'][number];

export async function getAnalytics(days: number, includeMoney: boolean): Promise<Analytics> {
  const [counts, byDay, users, cars, hubs] = await Promise.all([
    pool.query<Analytics['bookings']>(
      `SELECT count(*)::int AS created,
              (count(*) FILTER (WHERE paid_at IS NOT NULL))::int AS paid,
              (count(*) FILTER (WHERE status = 'completed'))::int AS completed,
              (count(*) FILTER (WHERE status = 'cancelled'))::int AS cancelled,
              (count(*) FILTER (WHERE status = 'expired'))::int AS expired
       FROM bookings WHERE created_at >= ${SINCE}`,
      [days],
    ),
    pool.query<{ day: string; count: number }>(
      `SELECT to_char(g.day, 'YYYY-MM-DD') AS day, COALESCE(c.count, 0)::int AS count
       FROM generate_series(${SINCE}, current_date, interval '1 day') AS g(day)
       LEFT JOIN (
         SELECT created_at::date AS day, count(*) AS count
         FROM bookings WHERE created_at >= ${SINCE} GROUP BY created_at::date
       ) c ON c.day = g.day::date
       ORDER BY g.day`,
      [days],
    ),
    pool.query<Analytics['users']>(
      `SELECT (count(*) FILTER (WHERE created_at >= ${SINCE}))::int AS "newUsers",
              count(*)::int AS total,
              (count(*) FILTER (WHERE verification_status = 'verified'))::int AS verified
       FROM users WHERE deleted_at IS NULL`,
      [days],
    ),
    pool.query<{ status: string; count: number }>(
      `SELECT status::text AS status, count(*)::int AS count FROM cars GROUP BY status ORDER BY status`,
    ),
    pool.query<Analytics['topHubs'][number]>(
      `SELECT h.id, h.name, h.city, count(b.id)::int AS bookings
       FROM hubs h
       LEFT JOIN bookings b ON b.hub_id = h.id AND b.created_at >= ${SINCE}
       WHERE h.is_active = true
       GROUP BY h.id ORDER BY bookings DESC, h.name LIMIT 10`,
      [days],
    ),
  ]);

  const analytics: Analytics = {
    days,
    bookings: counts.rows[0] ?? { created: 0, paid: 0, completed: 0, cancelled: 0, expired: 0 },
    byDay: byDay.rows,
    users: users.rows[0] ?? { newUsers: 0, total: 0, verified: 0 },
    carsByStatus: cars.rows,
    topHubs: hubs.rows,
  };

  if (includeMoney) {
    const [booked, commission, refunded, paidOut] = await Promise.all([
      pool.query<{ currency: string; bookedMinor: number; bookings: number }>(
        `SELECT currency, SUM(subtotal_minor)::float8 AS "bookedMinor", count(*)::int AS bookings
         FROM bookings WHERE paid_at >= ${SINCE} GROUP BY currency`,
        [days],
      ),
      pool.query<{ currency: string; amount: number }>(
        `SELECT currency, (-SUM(amount_minor))::float8 AS amount
         FROM ledger_entries WHERE account = 'platform_revenue' AND created_at >= ${SINCE}
         GROUP BY currency`,
        [days],
      ),
      pool.query<{ currency: string; amount: number }>(
        `SELECT currency, SUM(amount_minor)::float8 AS amount
         FROM payments WHERE kind = 'refund' AND created_at >= ${SINCE} GROUP BY currency`,
        [days],
      ),
      pool.query<{ currency: string; amount: number }>(
        `SELECT currency, SUM(amount_minor)::float8 AS amount
         FROM payouts WHERE status = 'paid' AND reviewed_at >= ${SINCE} GROUP BY currency`,
        [days],
      ),
    ]);

    const byCurrency = new Map<string, MoneyRow>();
    const row = (currency: string): MoneyRow => {
      const key = currency.trim();
      let entry = byCurrency.get(key);
      if (!entry) {
        entry = {
          currency: key,
          bookedMinor: 0,
          bookings: 0,
          commissionMinor: 0,
          refundedMinor: 0,
          paidOutMinor: 0,
        };
        byCurrency.set(key, entry);
      }
      return entry;
    };
    for (const item of booked.rows) {
      const entry = row(item.currency);
      entry.bookedMinor = item.bookedMinor;
      entry.bookings = item.bookings;
    }
    for (const item of commission.rows) {
      row(item.currency).commissionMinor = item.amount;
    }
    for (const item of refunded.rows) {
      row(item.currency).refundedMinor = item.amount;
    }
    for (const item of paidOut.rows) {
      row(item.currency).paidOutMinor = item.amount;
    }
    analytics.money = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  }

  return analytics;
}

// ----- CSV exports -----

export type ExportKind = 'ledger' | 'payouts' | 'bookings' | 'payments';
export const EXPORT_MAX_ROWS = 50_000;

const EXPORTS: Record<ExportKind, { headers: string[]; sql: string }> = {
  ledger: {
    headers: [
      'created_at',
      'transaction_id',
      'kind',
      'booking_id',
      'account',
      'user_id',
      'currency',
      'amount_minor',
      'note',
    ],
    sql: `SELECT t.created_at, t.id, t.kind, t.booking_id, e.account::text, e.user_id, e.currency,
                 e.amount_minor, t.note
          FROM ledger_transactions t JOIN ledger_entries e ON e.transaction_id = t.id
          WHERE t.created_at >= $1::date AND t.created_at < ($2::date + 1)
          ORDER BY t.created_at, t.id, e.id LIMIT $3`,
  },
  payouts: {
    headers: [
      'requested_at',
      'payout_id',
      'owner_id',
      'amount_minor',
      'currency',
      'status',
      'reviewed_at',
      'provider_reference',
    ],
    sql: `SELECT p.created_at, p.id, p.owner_id, p.amount_minor, p.currency, p.status::text,
                 p.reviewed_at, p.provider_reference
          FROM payouts p
          WHERE p.created_at >= $1::date AND p.created_at < ($2::date + 1)
          ORDER BY p.created_at, p.id LIMIT $3`,
  },
  bookings: {
    headers: [
      'created_at',
      'booking_id',
      'status',
      'car',
      'hub',
      'renter_id',
      'owner_id',
      'start_date',
      'end_date',
      'days',
      'currency',
      'subtotal_minor',
      'deposit_minor',
      'commission_minor',
      'owner_share_minor',
      'paid_at',
      'refund_minor',
    ],
    sql: `SELECT b.created_at, b.id, b.status::text, c.make || ' ' || c.model, h.name,
                 b.renter_id, b.owner_id, to_char(b.start_date, 'YYYY-MM-DD'),
                 to_char(b.end_date, 'YYYY-MM-DD'), b.days, b.currency, b.subtotal_minor,
                 b.deposit_minor, b.commission_minor, b.owner_share_minor, b.paid_at,
                 b.refund_minor
          FROM bookings b
          JOIN cars c ON c.id = b.car_id
          JOIN hubs h ON h.id = b.hub_id
          WHERE b.created_at >= $1::date AND b.created_at < ($2::date + 1)
          ORDER BY b.created_at, b.id LIMIT $3`,
  },
  // Every payment received and every refund, with the M-Pesa code. A refund the system
  // recorded but finance staff have not sent yet has no code and the state "to send".
  payments: {
    headers: ['created_at', 'booking_id', 'kind', 'provider', 'code', 'state', 'amount_minor', 'currency'],
    sql: `SELECT p.created_at, p.booking_id, p.kind::text, p.provider,
                 CASE WHEN p.kind::text = 'charge' THEN COALESCE(a.provider_receipt, p.provider_reference)
                      WHEN p.provider_reference LIKE 'manual-%' THEN NULL
                      ELSE p.provider_reference END,
                 CASE WHEN p.kind::text = 'refund' AND p.provider_reference LIKE 'manual-%' THEN 'to send'
                      WHEN p.kind::text = 'refund' THEN 'sent'
                      ELSE 'received' END,
                 p.amount_minor, p.currency
          FROM payments p
          LEFT JOIN LATERAL (
            SELECT x.provider_receipt FROM payment_attempts x
            WHERE x.booking_id = p.booking_id AND x.status::text = 'succeeded'
            ORDER BY x.completed_at DESC NULLS LAST LIMIT 1
          ) a ON p.kind::text = 'charge'
          WHERE p.created_at >= $1::date AND p.created_at < ($2::date + 1)
          ORDER BY p.created_at, p.id LIMIT $3`,
  },
};

export async function buildExport(
  kind: ExportKind,
  from: string,
  to: string,
): Promise<{ headers: string[]; rows: CsvCell[][]; truncated: boolean }> {
  const spec = EXPORTS[kind];
  const result = await pool.query({
    text: spec.sql,
    values: [from, to, EXPORT_MAX_ROWS + 1],
    rowMode: 'array' as const,
  });
  const all = result.rows as CsvCell[][];
  return {
    headers: spec.headers,
    rows: all.slice(0, EXPORT_MAX_ROWS),
    truncated: all.length > EXPORT_MAX_ROWS,
  };
}

// File: backend/src/analytics/repository.ts
// END OF FILE