// Project: Via Nostra
// File: frontend/lib/pricing.ts
// Purpose: The price of a rental with the car's long-rental discounts, worked out the same way
//          the API does it, so the price shown in the booking box is the price the booking
//          gets: no discount below 7 days, the weekly percentage from 7 days, the monthly one
//          from 28 days, taken off the owner's price and rounded down to whole currency units.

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

export function rentalPrice(
  dailyPriceMinor: number,
  days: number,
  tiers: Tiers,
): { grossMinor: number; discountMinor: number; subtotalMinor: number; percent: number } {
  const grossMinor = dailyPriceMinor * days;
  const percent = tierPercent(days, tiers);
  const discountMinor = Math.floor((grossMinor * percent) / 10_000) * 100;
  return { grossMinor, discountMinor, subtotalMinor: grossMinor - discountMinor, percent };
}

// File: frontend/lib/pricing.ts
// END OF FILE