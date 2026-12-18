// Project: Via Nostra
// File: backend/src/late/fees.ts
// Purpose: The rules for late returns, as plain functions. A rental is late once today (in
//          Nairobi) is after the day it should have ended, for as long as the renter still has
//          the car. Each late day costs a percentage of the car's daily price (150% unless
//          LATE_FEE_PERCENT says otherwise, 0 switches late fees off), in whole currency
//          units. The fee is taken from the deposit, so it can never be more than the deposit.

import { daysBetween } from '../bookings/rules.js';

function parsePercent(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') {
    return 150;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= 1000 ? value : 150;
}

export const LATE_FEE_PERCENT = parsePercent(process.env.LATE_FEE_PERCENT);

// Today as YYYY-MM-DD in Nairobi (UTC+3), where the hubs are.
export function nairobiToday(nowMs: number = Date.now()): string {
  return new Date(nowMs + 3 * 3_600_000).toISOString().slice(0, 10);
}

// What one late day costs: the daily price times the percentage, in whole currency units.
export function lateFeePerDayMinor(dailyPriceMinor: number, percent: number = LATE_FEE_PERCENT): number {
  if (percent === 0) {
    return 0;
  }
  return Math.max(100, Math.round((dailyPriceMinor * percent) / 100 / 100) * 100);
}

export type LateFeeInfo = {
  lateDays: number;
  percent: number;
  feePerDayMinor: number;
  // What the late days add up to.
  accruedMinor: number;
  // The most that can be taken: what has built up, but never more than the deposit.
  maxChargeMinor: number;
};

export function lateFeeInfo(
  booking: { status: string; endDate: string; dailyPriceMinor: number; depositMinor: number },
  today: string,
  percent: number = LATE_FEE_PERCENT,
): LateFeeInfo {
  const feePerDayMinor = lateFeePerDayMinor(booking.dailyPriceMinor, percent);
  const lateDays = booking.status === 'in_progress' ? Math.max(0, daysBetween(booking.endDate, today)) : 0;
  const accruedMinor = lateDays * feePerDayMinor;
  return {
    lateDays,
    percent,
    feePerDayMinor,
    accruedMinor,
    maxChargeMinor: Math.min(accruedMinor, booking.depositMinor),
  };
}

// File: backend/src/late/fees.ts
// END OF FILE