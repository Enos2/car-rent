// Project: Via Nostra
// File: frontend/lib/pricing.ts
// Purpose: The price of a rental, worked out the same way the API does it, so the price shown
//          in the booking box is the price the booking gets: each day by its own date (a
//          Saturday or a Sunday costs the car's weekend price, in whole currency units), then
//          the long-rental discount (none below 7 days, the weekly percentage from 7 days, the
//          monthly one from 28 days) taken off and rounded down to whole units.

export type Tiers = { weeklyPercent: number; monthlyPercent: number };

export const WEEK_DAYS = 7;
export const MONTH_DAYS = 28;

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

export function weekendDailyMinor(dailyPriceMinor: number, weekendPercent: number): number {
  const changed = (dailyPriceMinor * (100 + weekendPercent)) / 100;
  return Math.max(100, Math.round(changed / 100) * 100);
}

export function rentalPrice(
  dailyPriceMinor: number,
  days: number,
  tiers: Tiers,
  startDate?: string,
  weekendPercent = 0,
): {
  weekdays: number;
  weekendDays: number;
  weekendDailyMinor: number;
  grossMinor: number;
  discountMinor: number;
  subtotalMinor: number;
  percent: number;
} {
  const weekendDays = startDate && weekendPercent !== 0 ? weekendDayCount(startDate, days) : 0;
  const weekendDaily = weekendDays > 0 ? weekendDailyMinor(dailyPriceMinor, weekendPercent) : dailyPriceMinor;
  const grossMinor = dailyPriceMinor * (days - weekendDays) + weekendDaily * weekendDays;
  const percent = tierPercent(days, tiers);
  const discountMinor = Math.floor((grossMinor * percent) / 10_000) * 100;
  return {
    weekdays: days - weekendDays,
    weekendDays,
    weekendDailyMinor: weekendDaily,
    grossMinor,
    discountMinor,
    subtotalMinor: grossMinor - discountMinor,
    percent,
  };
}

// File: frontend/lib/pricing.ts
// END OF FILE