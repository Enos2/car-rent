// Project: Via Nostra
// File: backend/src/extensions/service.ts
// Purpose: Extending a rental. A renter who has the car (the rental is in progress) can keep
//          it for more days: the extra nights must be free of other bookings and owner
//          blocks and the total must suit the car. The price is the owner's daily price for
//          the extra days at the booking's commission rate, with no extra deposit. The owner
//          is paid straight away (the renter already confirmed receiving the car, so there
//          is nothing to hold), the booking's end date, days and totals grow together (so
//          its receipt and the owner's statement stay right), and the ledger stays balanced.
//          With an instant payment provider the extension happens in one step. With one
//          that confirms later (M-Pesa) a payment is started and settled when the provider
//          answers; if the dates were taken by then, the money is refunded in full.

import type pg from 'pg';
import { MAX_AMOUNT_MINOR, daysBetween, todayIso } from '../bookings/rules.js';
import { config } from '../config.js';
import { pool } from '../db.js';
import { notifyMany } from '../notifications/service.js';
import type { NotificationInput } from '../notifications/service.js';
import { postLedgerTransaction } from '../payments/ledger.js';
import type { PaymentProvider, WebhookEvent } from '../payments/provider.js';

export type Run = (
  sql: string,
  params: unknown[],
) => Promise<{ rows: unknown[]; rowCount: number | null }>;

type BookingRow = {
  id: string;
  renterId: string;
  ownerId: string;
  carId: string;
  status: string;
  endDate: string;
  days: number;
  dailyPriceMinor: number;
  commissionBps: number;
  currency: string;
  maxDays: number;
  car: string;
};

export type Plan = {
  oldEndDate: string;
  newEndDate: string;
  extraDays: number;
  rentalMinor: number;
  commissionMinor: number;
  ownerShareMinor: number;
  currency: string;
  newTotalDays: number;
};

export type Evaluation =
  | { ok: true; booking: BookingRow; plan: Plan }
  | {
      ok: false;
      reason: 'not_found' | 'state' | 'date' | 'too_long' | 'taken' | 'too_large';
      message: string;
    };

const BLOCKING = `(
  b2.status IN ('confirmed', 'handed_over', 'in_progress')
  OR (b2.status = 'pending_payment' AND b2.expires_at > now())
)`;

function bookingSql(lock: boolean): string {
  return `
    SELECT b.id, b.renter_id AS "renterId", b.owner_id AS "ownerId", b.car_id AS "carId",
           b.status::text AS status, to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
           b.days::int AS days, b.daily_price_minor AS "dailyPriceMinor",
           b.commission_bps::int AS "commissionBps", b.currency,
           c.max_rental_days AS "maxDays", c.make || ' ' || c.model AS car
    FROM bookings b JOIN cars c ON c.id = b.car_id
    WHERE b.id = $1 ${lock ? 'FOR UPDATE OF b, c' : ''}`;
}

// The first night in the extra period that someone else has, or null when all are free.
async function firstTakenNight(
  run: Run,
  carId: string,
  bookingId: string,
  oldEnd: string,
  newEnd: string,
): Promise<string | null> {
  const result = await run(
    `SELECT to_char(min(x.s), 'YYYY-MM-DD') AS "firstTaken" FROM (
       SELECT b2.start_date AS s FROM bookings b2
       WHERE b2.car_id = $1 AND b2.id <> $2 AND b2.end_date > $3::date AND b2.start_date < $4::date
         AND ${BLOCKING}
       UNION ALL
       SELECT k.start_date FROM car_blocks k
       WHERE k.car_id = $1 AND k.end_date > $3::date AND k.start_date < $4::date
     ) x`,
    [carId, bookingId, oldEnd, newEnd],
  );
  return (result.rows as Array<{ firstTaken: string | null }>)[0]?.firstTaken ?? null;
}

async function evaluate(
  run: Run,
  bookingId: string,
  renterId: string,
  newEndDate: string,
  lock: boolean,
): Promise<Evaluation> {
  const found = await run(bookingSql(lock), [bookingId]);
  const booking = (found.rows as BookingRow[])[0];
  if (!booking || booking.renterId !== renterId) {
    return { ok: false, reason: 'not_found', message: 'Booking not found' };
  }
  if (booking.status !== 'in_progress') {
    return {
      ok: false,
      reason: 'state',
      message: 'You can extend a rental while you have the car, after you confirmed that you received it.',
    };
  }
  if (newEndDate <= booking.endDate) {
    return { ok: false, reason: 'date', message: `Choose a return date after the current one (${booking.endDate}).` };
  }
  if (newEndDate <= todayIso()) {
    return { ok: false, reason: 'date', message: 'Choose a return date after today.' };
  }

  const extraDays = daysBetween(booking.endDate, newEndDate);
  const newTotalDays = booking.days + extraDays;
  if (newTotalDays > booking.maxDays) {
    return {
      ok: false,
      reason: 'too_long',
      message: `This car can be rented for at most ${booking.maxDays} days in total, and you have it for ${booking.days} already.`,
    };
  }

  const taken = await firstTakenNight(run, booking.carId, booking.id, booking.endDate, newEndDate);
  if (taken !== null) {
    return {
      ok: false,
      reason: 'taken',
      message:
        taken <= booking.endDate
          ? `The car is booked by someone else from ${taken}, so this rental cannot be extended.`
          : `The car is booked by someone else from ${taken}. The latest return date you can choose is ${taken}.`,
    };
  }

  const rentalMinor = booking.dailyPriceMinor * extraDays;
  if (rentalMinor > MAX_AMOUNT_MINOR) {
    return { ok: false, reason: 'too_large', message: 'The amount is too large.' };
  }
  const commissionMinor = Math.round((rentalMinor * booking.commissionBps) / 10_000);
  return {
    ok: true,
    booking,
    plan: {
      oldEndDate: booking.endDate,
      newEndDate,
      extraDays,
      rentalMinor,
      commissionMinor,
      ownerShareMinor: rentalMinor - commissionMinor,
      currency: booking.currency.trim(),
      newTotalDays,
    },
  };
}

// What an extension would cost, without changing anything.
export function quoteExtension(bookingId: string, renterId: string, newEndDate: string): Promise<Evaluation> {
  return evaluate((sql, params) => pool.query(sql, params), bookingId, renterId, newEndDate, false);
}

type ApplyArgs = {
  bookingId: string;
  renterId: string;
  ownerId: string;
  plan: Plan;
};

// Records a paid extension: the charge, the ledger (the renter's money, the owner's share and
// Via Nostra's commission) and the longer booking. The caller saves the extension row.
async function applyExtension(
  client: pg.PoolClient,
  args: ApplyArgs,
  providerName: string,
  reference: string,
): Promise<void> {
  const { plan } = args;
  await client.query(
    `INSERT INTO payments (booking_id, kind, provider, provider_reference, amount_minor, currency)
     VALUES ($1, 'charge', $2, $3, $4, $5)`,
    [args.bookingId, providerName, reference, plan.rentalMinor, plan.currency],
  );
  const lines = [
    { account: 'platform_cash' as const, amountMinor: plan.rentalMinor },
    { account: 'owner_payable' as const, amountMinor: -plan.ownerShareMinor, userId: args.ownerId },
    { account: 'platform_revenue' as const, amountMinor: -plan.commissionMinor },
  ].filter((line) => line.amountMinor !== 0);
  await postLedgerTransaction(client, {
    kind: 'booking_extended',
    currency: plan.currency,
    bookingId: args.bookingId,
    createdBy: args.renterId,
    note: `Extended to ${plan.newEndDate}`,
    lines,
  });
  await client.query(
    `UPDATE bookings
     SET end_date = $2::date, days = days + $3, subtotal_minor = subtotal_minor + $4,
         commission_minor = commission_minor + $5, owner_share_minor = owner_share_minor + $6,
         updated_at = now()
     WHERE id = $1`,
    [args.bookingId, plan.newEndDate, plan.extraDays, plan.rentalMinor, plan.commissionMinor, plan.ownerShareMinor],
  );
}

function extendedNotes(booking: BookingRow, plan: Plan, ownerId: string, renterId: string): NotificationInput[] {
  return [
    {
      userId: renterId,
      kind: 'booking',
      title: 'Your rental was extended',
      body: `${booking.car}: you now return it on ${plan.newEndDate}.`,
      link: `/bookings/${booking.id}`,
    },
    {
      userId: ownerId,
      kind: 'booking',
      title: 'The rental of your car was extended',
      body: `${booking.car}: the renter keeps it until ${plan.newEndDate}. Your share of the extra ${plan.extraDays} ${plan.extraDays === 1 ? 'day' : 'days'} (${(plan.ownerShareMinor / 100).toFixed(2)} ${plan.currency}) is in your balance.`,
      link: '/owner/bookings',
    },
  ];
}

export type NowOutcome = Evaluation | { ok: true; booking: BookingRow; plan: Plan; done: true };

// Extends the rental at once, charging with an instant payment provider.
export async function extendBookingNow(args: {
  bookingId: string;
  renterId: string;
  newEndDate: string;
  provider: PaymentProvider;
}): Promise<Evaluation> {
  const client = await pool.connect();
  let evaluation: Evaluation;
  try {
    await client.query('BEGIN');
    evaluation = await evaluate((sql, params) => client.query(sql, params), args.bookingId, args.renterId, args.newEndDate, true);
    if (!evaluation.ok) {
      await client.query('ROLLBACK');
      return evaluation;
    }
    const { booking, plan } = evaluation;
    const charge = await args.provider.charge({
      bookingId: booking.id,
      amountMinor: plan.rentalMinor,
      currency: plan.currency,
    });
    await applyExtension(client, { bookingId: booking.id, renterId: booking.renterId, ownerId: booking.ownerId, plan }, args.provider.name, charge.reference);
    await client.query(
      `INSERT INTO booking_extensions
         (booking_id, old_end_date, new_end_date, extra_days, rental_minor, commission_minor,
          owner_share_minor, currency, status, paid_at)
       VALUES ($1, $2::date, $3::date, $4, $5, $6, $7, $8, 'paid', now())`,
      [booking.id, plan.oldEndDate, plan.newEndDate, plan.extraDays, plan.rentalMinor, plan.commissionMinor, plan.ownerShareMinor, plan.currency],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  await notifyMany(extendedNotes(evaluation.booking, evaluation.plan, evaluation.booking.ownerId, evaluation.booking.renterId));
  return evaluation;
}

export type StartOutcome =
  | Extract<Evaluation, { ok: false }>
  | {
      ok: true;
      plan: Plan;
      extensionId: string;
      reference: string | null;
      checkoutUrl: string | null;
      reused: boolean;
    };

// Starts a payment for an extension with a provider that confirms later (M-Pesa). The dates
// are checked again when the provider answers.
export async function startAsyncExtension(args: {
  bookingId: string;
  renterId: string;
  newEndDate: string;
  provider: PaymentProvider;
  phone?: string;
}): Promise<StartOutcome> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const evaluation = await evaluate((sql, params) => client.query(sql, params), args.bookingId, args.renterId, args.newEndDate, true);
    if (!evaluation.ok) {
      await client.query('ROLLBACK');
      return evaluation;
    }
    const { plan } = evaluation;

    // A payment that waited too long is dropped, so the renter can try again.
    await client.query(
      `UPDATE booking_extensions SET status = 'cancelled', cancel_reason = 'The payment window passed'
       WHERE booking_id = $1 AND status = 'pending_payment'
         AND created_at <= now() - make_interval(mins => $2::int)`,
      [args.bookingId, config.paymentPendingMinutes],
    );
    const waiting = await client.query<{ id: string; newEndDate: string; reference: string | null; checkoutUrl: string | null }>(
      `SELECT e.id, to_char(e.new_end_date, 'YYYY-MM-DD') AS "newEndDate",
              a.provider_reference AS reference, a.checkout_url AS "checkoutUrl"
       FROM booking_extensions e
       LEFT JOIN payment_attempts a ON a.extension_id = e.id AND a.status = 'pending'
       WHERE e.booking_id = $1 AND e.status = 'pending_payment'
       ORDER BY e.created_at DESC LIMIT 1`,
      [args.bookingId],
    );
    const existing = waiting.rows[0];
    if (existing) {
      await client.query('ROLLBACK');
      if (existing.newEndDate === plan.newEndDate) {
        return { ok: true, plan, extensionId: existing.id, reference: existing.reference, checkoutUrl: existing.checkoutUrl, reused: true };
      }
      return {
        ok: false,
        reason: 'state',
        message: 'A payment for another extension is already waiting. Finish it, or try again in a few minutes.',
      };
    }

    const extension = await client.query<{ id: string }>(
      `INSERT INTO booking_extensions
         (booking_id, old_end_date, new_end_date, extra_days, rental_minor, commission_minor, owner_share_minor, currency)
       VALUES ($1, $2::date, $3::date, $4, $5, $6, $7, $8) RETURNING id`,
      [args.bookingId, plan.oldEndDate, plan.newEndDate, plan.extraDays, plan.rentalMinor, plan.commissionMinor, plan.ownerShareMinor, plan.currency],
    );
    const extensionId = extension.rows[0]?.id;
    const attempt = await client.query<{ id: string }>(
      `INSERT INTO payment_attempts (booking_id, provider, amount_minor, currency, extension_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [args.bookingId, args.provider.name, plan.rentalMinor, plan.currency, extensionId],
    );
    const attemptId = attempt.rows[0]?.id;
    if (!extensionId || !attemptId) {
      throw new Error('The extension payment was not saved');
    }

    const started = await args.provider.startCharge({
      bookingId: args.bookingId,
      attemptId,
      amountMinor: plan.rentalMinor,
      currency: plan.currency,
      ...(args.phone ? { phone: args.phone } : {}),
    });
    await client.query(
      `UPDATE payment_attempts SET provider_reference = $2, checkout_url = $3, phone = $4 WHERE id = $1`,
      [attemptId, started.reference, started.checkoutUrl, args.phone ?? null],
    );
    await client.query('COMMIT');
    return { ok: true, plan, extensionId, reference: started.reference, checkoutUrl: started.checkoutUrl, reused: false };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export type SettleOutcome = 'unknown' | 'already_processed' | 'confirmed' | 'failed' | 'refunded_late' | 'needs_review';

type AttemptRow = {
  id: string;
  extensionId: string | null;
  amountMinor: number;
  currency: string;
  status: string;
};

type ExtensionRow = {
  id: string;
  status: string;
  oldEndDate: string;
  newEndDate: string;
  extraDays: number;
  rentalMinor: number;
  commissionMinor: number;
  ownerShareMinor: number;
  currency: string;
  bookingId: string;
  renterId: string;
  ownerId: string;
  carId: string;
  bookingStatus: string;
  endDate: string;
  car: string;
};

// Handles the payment provider's answer about an extension payment, exactly once.
export async function settleExtensionPayment(provider: PaymentProvider, event: WebhookEvent): Promise<SettleOutcome> {
  const client = await pool.connect();
  const notes: NotificationInput[] = [];
  let result: SettleOutcome = 'unknown';
  try {
    await client.query('BEGIN');
    const foundAttempt = await client.query<AttemptRow>(
      `SELECT id, extension_id AS "extensionId", amount_minor AS "amountMinor", currency, status::text AS status
       FROM payment_attempts WHERE provider = $1 AND provider_reference = $2 FOR UPDATE`,
      [provider.name, event.reference],
    );
    const attempt = foundAttempt.rows[0];
    if (!attempt || !attempt.extensionId) {
      await client.query('ROLLBACK');
      return 'unknown';
    }
    if (attempt.status !== 'pending') {
      await client.query('ROLLBACK');
      return 'already_processed';
    }

    const foundExtension = await client.query<ExtensionRow>(
      `SELECT e.id, e.status::text AS status, to_char(e.old_end_date, 'YYYY-MM-DD') AS "oldEndDate",
              to_char(e.new_end_date, 'YYYY-MM-DD') AS "newEndDate", e.extra_days AS "extraDays",
              e.rental_minor AS "rentalMinor", e.commission_minor AS "commissionMinor",
              e.owner_share_minor AS "ownerShareMinor", e.currency,
              b.id AS "bookingId", b.renter_id AS "renterId", b.owner_id AS "ownerId", b.car_id AS "carId",
              b.status::text AS "bookingStatus", to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
              c.make || ' ' || c.model AS car
       FROM booking_extensions e
       JOIN bookings b ON b.id = e.booking_id
       JOIN cars c ON c.id = b.car_id
       WHERE e.id = $1
       FOR UPDATE OF e, b, c`,
      [attempt.extensionId],
    );
    const ext = foundExtension.rows[0];
    if (!ext) {
      throw new Error('The extension of a payment attempt is missing');
    }
    const plan: Plan = {
      oldEndDate: ext.oldEndDate,
      newEndDate: ext.newEndDate,
      extraDays: ext.extraDays,
      rentalMinor: ext.rentalMinor,
      commissionMinor: ext.commissionMinor,
      ownerShareMinor: ext.ownerShareMinor,
      currency: ext.currency.trim(),
      newTotalDays: 0,
    };
    const bookingLink = `/bookings/${ext.bookingId}`;

    if (event.status === 'failed') {
      const reason = (event.reason ?? '').slice(0, 300) || null;
      await client.query(`UPDATE payment_attempts SET status = 'failed', failure_reason = $2, completed_at = now() WHERE id = $1`, [attempt.id, reason]);
      await client.query(`UPDATE booking_extensions SET status = 'cancelled', cancel_reason = 'The payment failed' WHERE id = $1 AND status = 'pending_payment'`, [ext.id]);
      notes.push({
        userId: ext.renterId,
        kind: 'booking',
        title: 'Your extension payment did not go through',
        body: `${ext.car}: ${reason ?? 'The payment was not completed'}. Your rental was not extended. You can try again.`,
        link: bookingLink,
      });
      result = 'failed';
    } else if (
      event.amountMinor !== attempt.amountMinor ||
      event.currency !== attempt.currency.trim() ||
      attempt.amountMinor !== ext.rentalMinor
    ) {
      // Money may have arrived in a different amount. Never guess: a person must look.
      await client.query(
        `UPDATE payment_attempts SET status = 'needs_review', failure_reason = $2, completed_at = now() WHERE id = $1`,
        [attempt.id, `The provider reported ${event.amountMinor} ${event.currency}, expected ${attempt.amountMinor} ${attempt.currency}`],
      );
      const staff = await pool.query<{ id: string }>(
        `SELECT id FROM users WHERE is_active AND roles && ARRAY['finance_admin', 'super_admin']::text[]`,
      );
      for (const member of staff.rows) {
        notes.push({
          userId: member.id,
          kind: 'payout',
          title: 'A payment needs review',
          body: `An extension payment for the ${ext.car} did not match the amount we expected. Check it with the payment provider before doing anything else.`,
          link: `/admin/bookings/${ext.bookingId}`,
        });
      }
      result = 'needs_review';
    } else {
      // The dates may have been taken, or the rental may have ended, while the renter paid.
      const taken = await firstTakenNight((sql, params) => client.query(sql, params), ext.carId, ext.bookingId, ext.oldEndDate, ext.newEndDate);
      const acceptable =
        ext.status === 'pending_payment' && ext.bookingStatus === 'in_progress' && ext.endDate === ext.oldEndDate && taken === null;

      if (acceptable) {
        await applyExtension(client, { bookingId: ext.bookingId, renterId: ext.renterId, ownerId: ext.ownerId, plan }, provider.name, event.reference);
        await client.query(`UPDATE booking_extensions SET status = 'paid', paid_at = now() WHERE id = $1`, [ext.id]);
        await client.query(
          `UPDATE payment_attempts SET status = 'succeeded', completed_at = now(), provider_receipt = $2 WHERE id = $1`,
          [attempt.id, event.providerReceipt ?? null],
        );
        notes.push(
          ...extendedNotes(
            { id: ext.bookingId, renterId: ext.renterId, ownerId: ext.ownerId, carId: ext.carId, status: ext.bookingStatus, endDate: ext.endDate, days: 0, dailyPriceMinor: 0, commissionBps: 0, currency: plan.currency, maxDays: 0, car: ext.car },
            plan,
            ext.ownerId,
            ext.renterId,
          ),
        );
        result = 'confirmed';
      } else {
        // Too late: give all of it back.
        const refund = await provider.refund({ bookingId: ext.bookingId, amountMinor: plan.rentalMinor, currency: plan.currency });
        await client.query(
          `INSERT INTO payments (booking_id, kind, provider, provider_reference, amount_minor, currency)
           VALUES ($1, 'charge', $2, $3, $4, $5), ($1, 'refund', $2, $6, $4, $5)`,
          [ext.bookingId, provider.name, event.reference, plan.rentalMinor, plan.currency, refund.reference],
        );
        await postLedgerTransaction(client, {
          kind: 'extension_payment_received',
          currency: plan.currency,
          bookingId: ext.bookingId,
          lines: [
            { account: 'platform_cash', amountMinor: plan.rentalMinor },
            { account: 'booking_escrow', amountMinor: -plan.rentalMinor },
          ],
        });
        await postLedgerTransaction(client, {
          kind: 'late_payment_refunded',
          currency: plan.currency,
          bookingId: ext.bookingId,
          note: 'The extension could not be applied when the payment arrived',
          lines: [
            { account: 'booking_escrow', amountMinor: plan.rentalMinor },
            { account: 'platform_cash', amountMinor: -plan.rentalMinor },
          ],
        });
        await client.query(
          `UPDATE booking_extensions SET status = 'cancelled', cancel_reason = 'The dates were no longer available' WHERE id = $1 AND status = 'pending_payment'`,
          [ext.id],
        );
        await client.query(
          `UPDATE payment_attempts SET status = 'refunded_late', completed_at = now(), provider_receipt = $2 WHERE id = $1`,
          [attempt.id, event.providerReceipt ?? null],
        );
        notes.push({
          userId: ext.renterId,
          kind: 'booking',
          title: 'Your extension payment was refunded',
          body: `${ext.car}: the extra days were no longer available when your payment arrived, so your rental was not extended and the payment is being refunded in full.`,
          link: bookingLink,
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
  return result;
}

// File: backend/src/extensions/service.ts
// END OF FILE