// Project: Via Nostra
// File: backend/src/payments/refunds.ts
// Purpose: The database work for M-Pesa refunds that finance staff send by hand: list the
//          refunds still to send (with the renter's name and the phone they paid from),
//          and mark one as sent by replacing its "manual-" reference with the M-Pesa
//          transaction code of the money that was sent.

import { pool } from '../db.js';

export type RefundDue = {
  id: string;
  bookingId: string;
  renterId: string;
  renterName: string;
  phone: string | null;
  car: string;
  amountMinor: number;
  currency: string;
  createdAt: Date;
};

const DUE = `p.kind = 'refund' AND p.provider = 'mpesa' AND p.provider_reference LIKE 'manual-%'`;

export async function listRefundsDue(
  limit: number,
  offset: number,
): Promise<{ items: RefundDue[]; total: number }> {
  const total = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM payments p WHERE ${DUE}`,
  );
  const items = await pool.query<RefundDue>(
    `SELECT p.id, p.booking_id AS "bookingId", b.renter_id AS "renterId",
            u.full_name AS "renterName",
            (SELECT a.phone FROM payment_attempts a
             WHERE a.booking_id = p.booking_id AND a.phone IS NOT NULL
               AND a.status IN ('succeeded', 'refunded_late')
             ORDER BY a.completed_at DESC NULLS LAST LIMIT 1) AS phone,
            c.make || ' ' || c.model AS car,
            p.amount_minor AS "amountMinor", p.currency, p.created_at AS "createdAt"
     FROM payments p
     JOIN bookings b ON b.id = p.booking_id
     JOIN users u ON u.id = b.renter_id
     JOIN cars c ON c.id = b.car_id
     WHERE ${DUE}
     ORDER BY p.created_at
     LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return {
    items: items.rows.map((row) => ({ ...row, currency: row.currency.trim() })),
    total: total.rows[0]?.count ?? 0,
  };
}

export type SentRefund = { bookingId: string; renterId: string; amountMinor: number; currency: string };

// Returns null when the refund does not exist or was already marked as sent.
export async function markRefundSent(id: string, mpesaCode: string): Promise<SentRefund | null> {
  const result = await pool.query<SentRefund>(
    `UPDATE payments p SET provider_reference = $2
     FROM bookings b
     WHERE p.id = $1 AND b.id = p.booking_id AND ${DUE}
     RETURNING p.booking_id AS "bookingId", b.renter_id AS "renterId",
               p.amount_minor AS "amountMinor", p.currency`,
    [id, mpesaCode],
  );
  const row = result.rows[0];
  return row ? { ...row, currency: row.currency.trim() } : null;
}

// File: backend/src/payments/refunds.ts
// END OF FILE