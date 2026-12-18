// Project: Via Nostra
// File: backend/src/receipts/data.ts
// Purpose: Works out what goes on a receipt. A renter's payment receipt (what they paid:
//          the rental at the owner's price, any long-rental discount, any discount code,
//          and the refundable deposit, and how) exists once a booking is paid. An owner's
//          earnings statement (the rental at the owner's price, any long-rental discount
//          the owner offered, Via Nostra's full commission, any late-return fee and damage
//          deduction paid to the owner, and what the owner earned) exists once the renter
//          confirmed receiving the car; a discount code never changes it, because Via Nostra
//          pays for those. Each gets a permanent sequential number the first time it is
//          asked for.

import { getBookingItem, listPayments } from '../bookings/repository.js';
import { pool } from '../db.js';

export type ReceiptKind = 'payment' | 'owner_statement';

export type Receipt = {
  kind: ReceiptKind;
  number: string;
  issuedAt: Date;
  currency: string;
  party: { label: string; name: string };
  booking: {
    id: string;
    car: string;
    plateNumber: string;
    startDate: string;
    endDate: string;
    days: number;
    hubName: string;
    hubAddress: string;
    hubCity: string;
  };
  lines: Array<{ label: string; amountMinor: number }>;
  totalLabel: string;
  totalMinor: number;
  payment: { method: string; code: string | null } | null;
  notes: string[];
};

export type ReceiptOutcome =
  | { ok: true; receipt: Receipt }
  | { ok: false; reason: 'not_found' | 'not_ready' };

export function formatMoney(minor: number, currency: string): string {
  const amount = minor / 100;
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: currency.trim() }).format(amount);
  } catch {
    return `${currency.trim()} ${amount.toFixed(2)}`;
  }
}

function methodLabel(provider: string): string {
  if (provider === 'mpesa') {
    return 'M-Pesa';
  }
  return provider.startsWith('test') ? 'Test payment (no real money)' : provider;
}

export async function getReceipt(
  bookingId: string,
  viewerId: string,
  kind: ReceiptKind,
): Promise<ReceiptOutcome> {
  const booking = await getBookingItem(bookingId);
  const allowed = booking !== null && (kind === 'payment' ? booking.renterId === viewerId : booking.ownerId === viewerId);
  if (!booking || !allowed) {
    return { ok: false, reason: 'not_found' };
  }
  if (kind === 'payment' ? !booking.paidAt : !booking.receiptConfirmedAt) {
    return { ok: false, reason: 'not_ready' };
  }

  // The first request issues the number; every later request gets the same one.
  const issued = await pool.query<{ number: string; issuedAt: Date }>(
    `INSERT INTO receipts (booking_id, kind) VALUES ($1, $2::receipt_kind)
     ON CONFLICT (booking_id, kind) DO UPDATE SET kind = EXCLUDED.kind
     RETURNING number::text AS number, issued_at AS "issuedAt"`,
    [booking.id, kind],
  );
  const row = issued.rows[0];
  if (!row) {
    throw new Error('The receipt number was not issued');
  }

  const hub = await pool.query<{ address: string }>(`SELECT address FROM hubs WHERE id = $1`, [booking.hubId]);
  const late = await pool.query<{ lateFee: number }>(`SELECT late_fee_minor AS "lateFee" FROM bookings WHERE id = $1`, [booking.id]);
  const lateFee = late.rows[0]?.lateFee ?? 0;
  const days = `${booking.days} ${booking.days === 1 ? 'day' : 'days'}`;
  const codeDiscount = booking.discountMinor;
  const longStay = booking.longStayDiscountMinor;
  // The rental at the owner's own price, before any discount.
  const grossMinor = booking.subtotalMinor + codeDiscount + longStay;
  const common = {
    number: `VN-${row.number.padStart(6, '0')}`,
    issuedAt: row.issuedAt,
    currency: booking.currency.trim(),
    booking: {
      id: booking.id,
      car: `${booking.carMake} ${booking.carModel}`,
      plateNumber: booking.plateNumber,
      startDate: booking.startDate,
      endDate: booking.endDate,
      days: booking.days,
      hubName: booking.hubName,
      hubAddress: hub.rows[0]?.address ?? '',
      hubCity: booking.hubCity,
    },
  };
  const longStayLabel = `Long-rental discount${grossMinor > 0 ? ` (${Math.round((longStay / grossMinor) * 100)}%)` : ''}`;

  if (kind === 'owner_statement') {
    // The owner sees their own price and the full commission: a discount code is Via Nostra's
    // cost and never changes what the owner earns. A long-rental discount is the owner's own.
    // What was kept from the deposit is paid to the owner: the late-return fee, and the rest as damage.
    const deduction = booking.depositDeductionMinor;
    const damage = Math.max(0, deduction - lateFee);
    const lines = [{ label: `Rental income, ${days}`, amountMinor: grossMinor }];
    if (longStay > 0) {
      lines.push({ label: longStayLabel, amountMinor: -longStay });
    }
    lines.push({
      label: `Via Nostra commission (${booking.commissionBps / 100}%)`,
      amountMinor: -(booking.commissionMinor + codeDiscount),
    });
    if (lateFee > 0) {
      lines.push({ label: 'Late-return fee paid to you', amountMinor: lateFee });
    }
    if (damage > 0) {
      lines.push({ label: 'Damage deduction paid to you', amountMinor: damage });
    }
    return {
      ok: true,
      receipt: {
        ...common,
        kind,
        party: { label: 'Statement for', name: booking.ownerName },
        lines,
        totalLabel: 'Total earned',
        totalMinor: booking.ownerShareMinor + deduction,
        payment: null,
        notes: [
          'What you can withdraw appears in your balance on the payouts page.',
          'This is a statement of earnings. It is not a tax invoice.',
        ],
      },
    };
  }

  const attempt = await pool.query<{ provider: string; providerReceipt: string | null; providerReference: string | null }>(
    `SELECT provider, provider_receipt AS "providerReceipt", provider_reference AS "providerReference"
     FROM payment_attempts
     WHERE booking_id = $1 AND status = 'succeeded'
     ORDER BY completed_at DESC NULLS LAST LIMIT 1`,
    [booking.id],
  );
  let provider = attempt.rows[0]?.provider ?? '';
  let code = attempt.rows[0]?.providerReceipt ?? attempt.rows[0]?.providerReference ?? null;
  if (!provider) {
    const charge = (await listPayments(booking.id)).find((payment) => payment.kind === 'charge');
    provider = charge?.provider ?? 'unknown';
    code = charge?.providerReference ?? null;
  }

  const lines = [{ label: `Rental, ${days}`, amountMinor: grossMinor }];
  if (longStay > 0) {
    lines.push({ label: longStayLabel, amountMinor: -longStay });
  }
  if (codeDiscount > 0) {
    lines.push({
      label: `Discount${booking.promoCode ? ` (${booking.promoCode})` : ''}`,
      amountMinor: -codeDiscount,
    });
  }
  lines.push({ label: 'Refundable deposit', amountMinor: booking.depositMinor });

  const notes = ['The deposit is refundable. It is returned after the car is back, minus any late-return fee or damage deduction.'];
  if (lateFee > 0) {
    notes.push(`A late-return fee of ${formatMoney(lateFee, booking.currency)} was kept from your deposit because the car came back after the rental ended.`);
  }
  if (booking.status === 'cancelled' && booking.refundMinor !== null) {
    notes.push(`Refunded to you after cancellation: ${formatMoney(booking.refundMinor, booking.currency)}.`);
  }
  return {
    ok: true,
    receipt: {
      ...common,
      kind,
      party: { label: 'Received from', name: booking.renterName },
      lines,
      totalLabel: 'Total paid',
      totalMinor: booking.subtotalMinor + booking.depositMinor,
      payment: { method: methodLabel(provider), code },
      notes,
    },
  };
}

// File: backend/src/receipts/data.ts
// END OF FILE