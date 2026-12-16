// Project: Via Nostra
// File: backend/src/payments/attempts.ts
// Purpose: Payments that the provider confirms later. startAsyncPayment begins one
//          (and reuses a payment already under way, so a double click never charges
//          twice). settlePayment handles the provider's answer exactly once: a good
//          payment confirms the booking and remembers the provider's transaction code;
//          a failed one tells the renter; a wrong amount is flagged for a person to
//          check; and a payment that arrives too late (the booking expired, was
//          cancelled, was taken by someone else or was already paid) is refunded in
//          full. A payment that belongs to a rental extension is handed to the extension
//          code. Every money movement is written to the ledger.

import type pg from 'pg';
import { recordAudit } from '../audit/audit.js';
import type { AuditEntry } from '../audit/audit.js';
import { config } from '../config.js';
import { pool } from '../db.js';
import { settleExtensionPayment } from '../extensions/service.js';
import { notifyMany } from '../notifications/service.js';
import type { NotificationInput } from '../notifications/service.js';
import { postLedgerTransaction } from './ledger.js';
import type { PaymentProvider, WebhookEvent } from './provider.js';

export type AttemptStatus = 'pending' | 'succeeded' | 'failed' | 'refunded_late' | 'needs_review';

export type PaymentAttempt = {
  id: string;
  bookingId: string;
  provider: string;
  reference: string | null;
  amountMinor: number;
  currency: string;
  status: AttemptStatus;
  checkoutUrl: string | null;
  failureReason: string | null;
  createdAt: Date;
  completedAt: Date | null;
};

const ATTEMPT_COLUMNS = `
  id, booking_id AS "bookingId", provider, provider_reference AS reference,
  amount_minor AS "amountMinor", currency, status::text AS status,
  checkout_url AS "checkoutUrl", failure_reason AS "failureReason",
  created_at AS "createdAt", completed_at AS "completedAt"
`;

type BookingRow = {
  id: string;
  renterId: string;
  ownerId: string;
  carId: string;
  status: string;
  currency: string;
  subtotalMinor: number;
  depositMinor: number;
  startDate: string;
  endDate: string;
  expiresAt: Date | null;
  car: string;
};

// Reads and locks one booking, so two payments cannot change it at the same moment.
const LOCKED_BOOKING = `
  SELECT b.id, b.renter_id AS "renterId", b.owner_id AS "ownerId", b.car_id AS "carId",
         b.status::text AS status, b.currency, b.subtotal_minor AS "subtotalMinor",
         b.deposit_minor AS "depositMinor",
         to_char(b.start_date, 'YYYY-MM-DD') AS "startDate",
         to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
         b.expires_at AS "expiresAt", c.make || ' ' || c.model AS car
  FROM bookings b JOIN cars c ON c.id = b.car_id
  WHERE b.id = $1
  FOR UPDATE OF b
`;

// The latest payment attempt for a booking's own payment (not for an extension).
export async function getLatestAttempt(bookingId: string): Promise<PaymentAttempt | null> {
  const result = await pool.query<PaymentAttempt>(
    `SELECT ${ATTEMPT_COLUMNS} FROM payment_attempts
     WHERE booking_id = $1 AND extension_id IS NULL ORDER BY created_at DESC LIMIT 1`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

// ----- Starting a payment -----

export type StartOutcome =
  | { ok: true; attempt: PaymentAttempt; expiresAt: Date | null; reused: boolean }
  | { ok: false; reason: 'state' | 'expired' };

// Returns null when the booking does not exist or is not the renter's.
export async function startAsyncPayment(args: {
  bookingId: string;
  renterId: string;
  provider: PaymentProvider;
  phone?: string;
}): Promise<StartOutcome | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const found = await client.query<BookingRow>(LOCKED_BOOKING, [args.bookingId]);
    const booking = found.rows[0];
    if (!booking || booking.renterId !== args.renterId) {
      await client.query('ROLLBACK');
      return null;
    }
    if (booking.status !== 'pending_payment') {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'state' };
    }
    if (booking.expiresAt && booking.expiresAt.getTime() <= Date.now()) {
      await client.query(
        `UPDATE bookings SET status = 'expired', updated_at = now() WHERE id = $1`,
        [booking.id],
      );
      await client.query('COMMIT');
      return { ok: false, reason: 'expired' };
    }

    // A payment already under way is reused, so a double click never starts two.
    const existing = await client.query<PaymentAttempt>(
      `SELECT ${ATTEMPT_COLUMNS} FROM payment_attempts
       WHERE booking_id = $1 AND status = 'pending' AND provider_reference IS NOT NULL
         AND extension_id IS NULL
         AND created_at > now() - make_interval(mins => $2::int)
       ORDER BY created_at DESC LIMIT 1`,
      [booking.id, config.paymentPendingMinutes],
    );
    const reusable = existing.rows[0];
    if (reusable) {
      await client.query('COMMIT');
      return { ok: true, attempt: reusable, expiresAt: booking.expiresAt, reused: true };
    }

    const amountMinor = booking.subtotalMinor + booking.depositMinor;
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO payment_attempts (booking_id, provider, amount_minor, currency)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [booking.id, args.provider.name, amountMinor, booking.currency],
    );
    const attemptId = inserted.rows[0]?.id;
    if (!attemptId) {
      throw new Error('The payment attempt was not saved');
    }

    const started = await args.provider.startCharge({
      bookingId: booking.id,
      attemptId,
      amountMinor,
      currency: booking.currency,
      ...(args.phone ? { phone: args.phone } : {}),
    });

    const updated = await client.query<PaymentAttempt>(
      `UPDATE payment_attempts SET provider_reference = $2, checkout_url = $3, phone = $4
       WHERE id = $1 RETURNING ${ATTEMPT_COLUMNS}`,
      [attemptId, started.reference, started.checkoutUrl, args.phone ?? null],
    );
    const attempt = updated.rows[0];
    if (!attempt) {
      throw new Error('The payment attempt was not updated');
    }

    // Keep the car held while the renter finishes paying with the provider.
    const extended = await client.query<{ expiresAt: Date | null }>(
      `UPDATE bookings
       SET expires_at = GREATEST(expires_at, now() + make_interval(mins => $2::int)),
           updated_at = now()
       WHERE id = $1 RETURNING expires_at AS "expiresAt"`,
      [booking.id, config.paymentPendingMinutes],
    );

    await client.query('COMMIT');
    return { ok: true, attempt, expiresAt: extended.rows[0]?.expiresAt ?? null, reused: false };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// ----- Handling the provider's answer -----

export type SettleResult =
  | 'unknown'
  | 'already_processed'
  | 'confirmed'
  | 'failed'
  | 'refunded_late'
  | 'needs_review';

type AttemptRow = {
  id: string;
  bookingId: string;
  amountMinor: number;
  currency: string;
  status: string;
};

async function recordPaymentRow(
  client: pg.PoolClient,
  row: {
    bookingId: string;
    kind: 'charge' | 'refund';
    provider: string;
    reference: string;
    amountMinor: number;
    currency: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO payments (booking_id, kind, provider, provider_reference, amount_minor, currency)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [row.bookingId, row.kind, row.provider, row.reference, row.amountMinor, row.currency],
  );
}

export async function settlePayment(
  provider: PaymentProvider,
  event: WebhookEvent,
): Promise<SettleResult> {
  // A payment for a rental extension is settled by the extension code.
  const probe = await pool.query<{ extensionId: string | null }>(
    `SELECT extension_id AS "extensionId" FROM payment_attempts
     WHERE provider = $1 AND provider_reference = $2`,
    [provider.name, event.reference],
  );
  if (probe.rows[0]?.extensionId) {
    return settleExtensionPayment(provider, event);
  }

  const client = await pool.connect();
  const notes: NotificationInput[] = [];
  const audits: AuditEntry[] = [];
  let result: SettleResult = 'unknown';

  try {
    await client.query('BEGIN');

    // Lock the attempt first: a provider that sends the same message twice at once is
    // handled one after the other, and the second one finds it already done.
    const foundAttempt = await client.query<AttemptRow>(
      `SELECT id, booking_id AS "bookingId", amount_minor AS "amountMinor", currency,
              status::text AS status
       FROM payment_attempts WHERE provider = $1 AND provider_reference = $2 FOR UPDATE`,
      [provider.name, event.reference],
    );
    const attempt = foundAttempt.rows[0];
    if (!attempt) {
      await client.query('ROLLBACK');
      return 'unknown';
    }
    if (attempt.status !== 'pending') {
      await client.query('ROLLBACK');
      return 'already_processed';
    }

    const foundBooking = await client.query<BookingRow>(LOCKED_BOOKING, [attempt.bookingId]);
    const booking = foundBooking.rows[0];
    if (!booking) {
      throw new Error('The booking of a payment attempt is missing');
    }
    const total = booking.subtotalMinor + booking.depositMinor;

    if (event.status === 'failed') {
      const reason = (event.reason ?? '').slice(0, 300) || null;
      await client.query(
        `UPDATE payment_attempts SET status = 'failed', failure_reason = $2, completed_at = now()
         WHERE id = $1`,
        [attempt.id, reason],
      );
      notes.push({
        userId: booking.renterId,
        kind: 'booking',
        title: 'Your payment did not go through',
        body: `${booking.car}: ${reason ?? 'The payment was not completed'}. You can try again from your booking page.`,
        link: `/bookings/${booking.id}`,
      });
      result = 'failed';
    } else if (
      event.amountMinor !== attempt.amountMinor ||
      event.currency !== attempt.currency.trim() ||
      attempt.amountMinor !== total
    ) {
      // Money may have arrived in a different amount. Never guess: a person must look.
      await client.query(
        `UPDATE payment_attempts SET status = 'needs_review', failure_reason = $2, completed_at = now()
         WHERE id = $1`,
        [
          attempt.id,
          `The provider reported ${event.amountMinor} ${event.currency}, expected ${attempt.amountMinor} ${attempt.currency}`,
        ],
      );
      const staff = await pool.query<{ id: string }>(
        `SELECT id FROM users
         WHERE is_active AND roles && ARRAY['finance_admin', 'super_admin']::text[]`,
      );
      for (const member of staff.rows) {
        notes.push({
          userId: member.id,
          kind: 'payout',
          title: 'A payment needs review',
          body: `A payment for the ${booking.car} did not match the amount we expected. Check it with the payment provider before doing anything else.`,
          link: `/admin/bookings/${booking.id}`,
        });
      }
      audits.push({
        actorId: null,
        action: 'payment.needs_review',
        entityType: 'payment_attempt',
        entityId: attempt.id,
        metadata: {
          bookingId: booking.id,
          reported: `${event.amountMinor} ${event.currency}`,
          expected: `${attempt.amountMinor} ${attempt.currency}`,
        },
      });
      result = 'needs_review';
    } else {
      let accept = booking.status === 'pending_payment';

      // If the hold ran out, another renter may have taken the dates in the meantime.
      if (accept && booking.expiresAt && booking.expiresAt.getTime() <= Date.now()) {
        const clash = await client.query(
          `SELECT 1 FROM bookings b
           WHERE b.car_id = $1 AND b.id <> $2
             AND b.start_date < $4::date AND $3::date < b.end_date
             AND (b.status IN ('confirmed', 'handed_over', 'in_progress')
                  OR (b.status = 'pending_payment' AND b.expires_at > now()))
           LIMIT 1`,
          [booking.carId, booking.id, booking.startDate, booking.endDate],
        );
        accept = (clash.rowCount ?? 0) === 0;
      }

      // The money has arrived either way, so it is recorded first.
      await recordPaymentRow(client, {
        bookingId: booking.id,
        kind: 'charge',
        provider: provider.name,
        reference: event.reference,
        amountMinor: total,
        currency: attempt.currency,
      });
      await postLedgerTransaction(client, {
        kind: 'payment_received',
        currency: attempt.currency,
        bookingId: booking.id,
        createdBy: booking.renterId,
        lines: [
          { account: 'platform_cash', amountMinor: total },
          { account: 'booking_escrow', amountMinor: -booking.subtotalMinor },
          { account: 'deposit_held', amountMinor: -booking.depositMinor },
        ],
      });

      if (accept) {
        await client.query(
          `UPDATE bookings SET status = 'confirmed', paid_at = now(), expires_at = NULL,
                               updated_at = now()
           WHERE id = $1`,
          [booking.id],
        );
        await client.query(
          `UPDATE payment_attempts
           SET status = 'succeeded', completed_at = now(), provider_receipt = $2
           WHERE id = $1`,
          [attempt.id, event.providerReceipt ?? null],
        );
        notes.push(
          {
            userId: booking.renterId,
            kind: 'booking',
            title: 'Payment confirmed',
            body: `Your booking of the ${booking.car} is confirmed. Collect it at the hub on ${booking.startDate}. Your receipt is on your booking page.`,
            link: `/bookings/${booking.id}`,
          },
          {
            userId: booking.ownerId,
            kind: 'booking',
            title: 'New booking for your car',
            body: `A renter booked your ${booking.car} from ${booking.startDate} to ${booking.endDate}. They collect it at the hub.`,
            link: '/owner/bookings',
          },
        );
        result = 'confirmed';
      } else {
        // Too late (expired, cancelled, taken by someone else, or already paid): give it all back.
        const refund = await provider.refund({
          bookingId: booking.id,
          amountMinor: total,
          currency: attempt.currency,
        });
        await recordPaymentRow(client, {
          bookingId: booking.id,
          kind: 'refund',
          provider: provider.name,
          reference: refund.reference,
          amountMinor: total,
          currency: attempt.currency,
        });
        await postLedgerTransaction(client, {
          kind: 'late_payment_refunded',
          currency: attempt.currency,
          bookingId: booking.id,
          note: `Booking was ${booking.status} when the payment arrived`,
          lines: [
            { account: 'booking_escrow', amountMinor: booking.subtotalMinor },
            { account: 'deposit_held', amountMinor: booking.depositMinor },
            { account: 'platform_cash', amountMinor: -total },
          ],
        });
        if (booking.status === 'pending_payment') {
          await client.query(
            `UPDATE bookings SET status = 'expired', updated_at = now() WHERE id = $1`,
            [booking.id],
          );
        }
        await client.query(
          `UPDATE payment_attempts
           SET status = 'refunded_late', completed_at = now(), provider_receipt = $2
           WHERE id = $1`,
          [attempt.id, event.providerReceipt ?? null],
        );
        notes.push({
          userId: booking.renterId,
          kind: 'booking',
          title: 'Your payment was refunded',
          body: `A payment for the ${booking.car} arrived after the booking was no longer available (it expired, was cancelled, was taken or was already paid). We refunded it in full.`,
          link: `/bookings/${booking.id}`,
        });
        audits.push({
          actorId: null,
          action: 'payment.late_refunded',
          entityType: 'payment_attempt',
          entityId: attempt.id,
          metadata: { bookingId: booking.id, bookingStatus: booking.status },
        });
        result = 'refunded_late';
      }
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  await notifyMany(notes);
  for (const entry of audits) {
    try {
      await recordAudit(entry);
    } catch (error) {
      console.error('Could not record a payment audit entry:', error);
    }
  }
  return result;
}

// File: backend/src/payments/attempts.ts
// END OF FILE