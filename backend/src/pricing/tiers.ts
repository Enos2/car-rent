// Project: Via Nostra
// File: backend/src/pricing/tiers.ts
// Purpose: The price of a rental with long-rental discounts. A car can offer a percentage off
//          for 7 or more days and a larger one for 28 or more. The discount comes off the
//          owner's price (the owner chose to offer it), is rounded down to whole currency
//          units (M-Pesa takes no cents), and the commission is then worked out on what is
//          left, the same way as for any booking. With no discounts it gives exactly the
//          same numbers as the plain price.

import type { Price } from '../bookings/rules.js';

export type Tiers = { weeklyPercent: number; monthlyPercent: number };

export const WEEK_DAYS = 7;
export const MONTH_DAYS = 28;

// The percentage off for a rental of this many days.
export function tierPercent(days: number, tiers: Tiers): number {
  if (days >= MONTH_DAYS) {
    return tiers.monthlyPercent;
  }
  if (days >= WEEK_DAYS) {
    return tiers.weeklyPercent;
  }
  return 0;
}

export type RentalPrice = Price & {
  // The price before the discount.
  grossMinor: number;
  longStayDiscountMinor: number;
  longStayPercent: number;
};

export function priceRental(input: {
  dailyPriceMinor: number;
  days: number;
  depositMinor: number;
  commissionBps: number;
  tiers: Tiers;
}): RentalPrice {
  const grossMinor = input.dailyPriceMinor * input.days;
  const longStayPercent = tierPercent(input.days, input.tiers);
  // A whole number of currency units, rounded down.
  const longStayDiscountMinor = Math.floor((grossMinor * longStayPercent) / 10_000) * 100;
  const subtotalMinor = grossMinor - longStayDiscountMinor;
  const commissionMinor = Math.floor((subtotalMinor * input.commissionBps) / 10_000);
  return {
    grossMinor,
    longStayDiscountMinor,
    longStayPercent,
    subtotalMinor,
    depositMinor: input.depositMinor,
    commissionMinor,
    ownerShareMinor: subtotalMinor - commissionMinor,
    totalMinor: subtotalMinor + input.depositMinor,
  };
}

// File: backend/src/pricing/tiers.ts
// END OF FILE