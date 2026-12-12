// Project: Via Nostra
// File: backend/src/promocodes/evaluate.ts
// Purpose: Decides whether a discount code can be used on a rental and how much it takes
//          off. Via Nostra pays for a discount out of its own commission, so the discount
//          is capped to leave the commission above zero (the owner's share never
//          changes) and is rounded down to whole currency units (M-Pesa takes only whole
//          shillings). It checks the dates, the minimum length, the currency of a fixed
//          code, the total number of uses and the uses by this person. A use is given
//          back when its booking is cancelled or expires unpaid.

export type Run = (
  sql: string,
  params: unknown[],
) => Promise<{ rows: unknown[]; rowCount: number | null }>;

type PromoRow = {
  id: string;
  code: string;
  kind: 'percent' | 'fixed';
  percentBps: number | null;
  amountMinor: number | null;
  currency: string | null;
  startsAt: Date;
  expiresAt: Date;
  maxUses: number | null;
  perUserLimit: number;
  minDays: number;
  active: boolean;
};

export type PromoResult =
  | { ok: true; promoId: string; code: string; discountMinor: number }
  | { ok: false; message: string };

// How much a code takes off. Never more than the commission less one minor unit, never more
// than the rental itself, and always a whole number of currency units.
export function computeDiscountMinor(input: {
  kind: 'percent' | 'fixed';
  percentBps: number | null;
  amountMinor: number | null;
  grossSubtotalMinor: number;
  commissionMinor: number;
}): number {
  const raw =
    input.kind === 'percent'
      ? Math.floor((input.grossSubtotalMinor * (input.percentBps ?? 0)) / 10_000)
      : (input.amountMinor ?? 0);
  const room = Math.max(0, input.commissionMinor - 1);
  const capped = Math.min(raw, room, input.grossSubtotalMinor);
  return Math.floor(capped / 100) * 100;
}

// A booking uses up a code while it is paid, or while its payment window is still open.
const ACTIVE_BOOKING = `(
  b.status IN ('confirmed', 'handed_over', 'in_progress', 'completed')
  OR (b.status = 'pending_payment' AND b.expires_at > now())
)`;

export async function evaluatePromo(
  run: Run,
  args: {
    code: string;
    userId: string;
    currency: string;
    days: number;
    grossSubtotalMinor: number;
    commissionMinor: number;
    // True when the booking is being created, so two people cannot take the last use at once.
    lock: boolean;
  },
): Promise<PromoResult> {
  const code = args.code.trim().toUpperCase();
  const found = await run(
    `SELECT id, code, kind::text AS kind, percent_bps AS "percentBps",
            amount_minor AS "amountMinor", currency, starts_at AS "startsAt",
            expires_at AS "expiresAt", max_uses AS "maxUses",
            per_user_limit AS "perUserLimit", min_days AS "minDays", active
     FROM promo_codes WHERE code = $1 ${args.lock ? 'FOR UPDATE' : ''}`,
    [code],
  );
  const promo = (found.rows as PromoRow[])[0];
  // The same answer for a code that does not exist and one that was switched off.
  if (!promo || !promo.active) {
    return { ok: false, message: 'This code is not valid.' };
  }
  if (promo.startsAt.getTime() > Date.now()) {
    return { ok: false, message: 'This code is not valid yet.' };
  }
  if (promo.expiresAt.getTime() <= Date.now()) {
    return { ok: false, message: 'This code has expired.' };
  }
  if (promo.kind === 'fixed' && promo.currency?.trim() !== args.currency) {
    return { ok: false, message: `This code only works for rentals in ${promo.currency?.trim() ?? ''}.` };
  }
  if (args.days < promo.minDays) {
    return { ok: false, message: `This code needs a rental of at least ${promo.minDays} ${promo.minDays === 1 ? 'day' : 'days'}.` };
  }

  const usage = await run(
    `SELECT count(*)::int AS total, (count(*) FILTER (WHERE r.user_id = $2))::int AS mine
     FROM promo_redemptions r JOIN bookings b ON b.id = r.booking_id
     WHERE r.promo_id = $1 AND ${ACTIVE_BOOKING}`,
    [promo.id, args.userId],
  );
  const counts = (usage.rows as Array<{ total: number; mine: number }>)[0] ?? { total: 0, mine: 0 };
  if (promo.maxUses !== null && counts.total >= promo.maxUses) {
    return { ok: false, message: 'This code has been used up.' };
  }
  if (counts.mine >= promo.perUserLimit) {
    return { ok: false, message: 'You have already used this code.' };
  }

  const discountMinor = computeDiscountMinor({
    kind: promo.kind,
    percentBps: promo.percentBps,
    amountMinor: promo.amountMinor,
    grossSubtotalMinor: args.grossSubtotalMinor,
    commissionMinor: args.commissionMinor,
  });
  if (discountMinor <= 0) {
    return { ok: false, message: 'This code gives no discount on this rental.' };
  }
  return { ok: true, promoId: promo.id, code: promo.code, discountMinor };
}

// File: backend/src/promocodes/evaluate.ts
// END OF FILE