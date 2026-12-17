// Project: Via Nostra
// File: backend/src/pricing/tiers.ts
// Purpose: The price of a rental. Each day is priced by its own date: a day that falls on a
//          Saturday or a Sunday costs the car's weekend price (a percentage more or less than
//          the daily price, rounded to whole currency units). Then the long-rental discount
//          comes off (a percentage off for 7 or more days and a larger one for 28 or more,
//          taken off the owner's price and rounded down to whole units), and the commission
//          is worked out on what is left, the same way as for any booking. With no weekend
//          change and no discounts it gives exactly the same numbers as the plain price.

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

// How many of the days that start on a date fall on a Saturday or a Sunday.
export function weekendDayCount(startDate: string, days: number): number {
  const first = Date.parse(`${startDate}T00:00:00Z`);
  let count = 0;
  for (let index = 0; index < days; index += 1) {
    const weekday = new Date(first + index * 86_400_000).getUTCDay();
    if (weekday === 0 || weekday === 6) {
      count += 1;
    }
  }
  return count;
}

// The price of one weekend day: the daily price changed by a percentage, in whole currency
// units and never less than one unit.
export function weekendDailyMinor(dailyPriceMinor: number, weekendPercent: number): number {
  const changed = (dailyPriceMinor * (100 + weekendPercent)) / 100;
  return Math.max(100, Math.round(changed / 100) * 100);
}

// The rental before any long-rental discount: weekdays at the daily price, weekend days at
// the weekend price.
export function grossRentalMinor(
  dailyPriceMinor: number,
  days: number,
  startDate: string | undefined,
  weekendPercent: number,
): { grossMinor: number; weekendDays: number; weekendDailyMinor: number } {
  if (!startDate || weekendPercent === 0) {
    return { grossMinor: dailyPriceMinor * days, weekendDays: 0, weekendDailyMinor: dailyPriceMinor };
  }
  const weekendDays = weekendDayCount(startDate, days);
  const weekendDaily = weekendDailyMinor(dailyPriceMinor, weekendPercent);
  return {
    grossMinor: dailyPriceMinor * (days - weekendDays) + weekendDaily * weekendDays,
    weekendDays,
    weekendDailyMinor: weekendDaily,
  };
}

export type RentalPrice = Price & {
  // The price before the long-rental discount (with any weekend change in it).
  grossMinor: number;
  longStayDiscountMinor: number;
  longStayPercent: number;
  weekendDays: number;
};

export function priceRental(input: {
  dailyPriceMinor: number;
  days: number;
  depositMinor: number;
  commissionBps: number;
  tiers: Tiers;
  startDate?: string;
  weekendPercent?: number;
}): RentalPrice {
  const { grossMinor, weekendDays } = grossRentalMinor(
    input.dailyPriceMinor,
    input.days,
    input.startDate,
    input.weekendPercent ?? 0,
  );
  const longStayPercent = tierPercent(input.days, input.tiers);
  // A whole number of currency units, rounded down.
  const longStayDiscountMinor = Math.floor((grossMinor * longStayPercent) / 10_000) * 100;
  const subtotalMinor = grossMinor - longStayDiscountMinor;
  const commissionMinor = Math.floor((subtotalMinor * input.commissionBps) / 10_000);
  return {
    grossMinor,
    longStayDiscountMinor,
    longStayPercent,
    weekendDays,
    subtotalMinor,
    depositMinor: input.depositMinor,
    commissionMinor,
    ownerShareMinor: subtotalMinor - commissionMinor,
    totalMinor: subtotalMinor + input.depositMinor,
  };
}

// File: backend/src/pricing/tiers.ts
// END OF FILE