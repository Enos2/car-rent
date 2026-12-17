// Project: Via Nostra
// File: backend/tests/unit/pricing-tiers.test.ts
// Purpose: Tests the price of a rental without a database: which days fall on a weekend, the
//          weekend price in whole units, no discount below 7 days, the weekly discount from
//          7 days and the monthly from 28, the discount rounded down to whole currency units,
//          the commission worked out on what is left, the owner's share and the commission
//          always adding up to the price, and that a car with no changes gets exactly the
//          same numbers as the plain price.

import { describe, expect, it } from 'vitest';
import { calculatePrice } from '../../src/bookings/rules.js';
import { grossRentalMinor, priceRental, tierPercent, weekendDailyMinor, weekendDayCount } from '../../src/pricing/tiers.js';

const TIERS = { weeklyPercent: 10, monthlyPercent: 20 };
const NONE = { weeklyPercent: 0, monthlyPercent: 0 };

// 2026-12-18 is a Friday, so 19 is Saturday, 20 Sunday and 21 Monday.
describe('weekendDayCount', () => {
  it('counts the Saturdays and Sundays among the days that start on a date', () => {
    expect(weekendDayCount('2026-12-18', 3)).toBe(2); // Fri, Sat, Sun
    expect(weekendDayCount('2026-12-19', 1)).toBe(1); // Sat
    expect(weekendDayCount('2026-12-20', 1)).toBe(1); // Sun
    expect(weekendDayCount('2026-12-21', 5)).toBe(0); // Mon to Fri
    expect(weekendDayCount('2026-12-21', 7)).toBe(2); // a whole week
    expect(weekendDayCount('2026-12-18', 8)).toBe(2); // Fri to the next Fri
    expect(weekendDayCount('2026-12-18', 28)).toBe(8);
  });
});

describe('weekendDailyMinor', () => {
  it('changes the daily price by a percentage, in whole units, never below one unit', () => {
    expect(weekendDailyMinor(5000, 20)).toBe(6000);
    expect(weekendDailyMinor(5000, -20)).toBe(4000);
    expect(weekendDailyMinor(5000, 100)).toBe(10_000);
    expect(weekendDailyMinor(5000, -50)).toBe(2500);
    expect(weekendDailyMinor(3333, 10)).toBe(3700);
    expect(weekendDailyMinor(100, -50)).toBe(100);
    expect(weekendDailyMinor(5000, 20) % 100).toBe(0);
  });
});

describe('grossRentalMinor', () => {
  it('prices weekdays at the daily price and weekend days at the weekend price', () => {
    expect(grossRentalMinor(5000, 3, '2026-12-18', 20)).toMatchObject({ grossMinor: 17_000, weekendDays: 2 });
    expect(grossRentalMinor(5000, 5, '2026-12-21', 50)).toMatchObject({ grossMinor: 25_000, weekendDays: 0 });
    expect(grossRentalMinor(5000, 3, '2026-12-18', -20)).toMatchObject({ grossMinor: 13_000 });
  });

  it('gives the plain price with no change or no date', () => {
    expect(grossRentalMinor(5000, 3, '2026-12-18', 0).grossMinor).toBe(15_000);
    expect(grossRentalMinor(5000, 3, undefined, 50).grossMinor).toBe(15_000);
  });
});

describe('tierPercent', () => {
  it('gives no discount below 7 days, the weekly one from 7, and the monthly one from 28', () => {
    expect(tierPercent(1, TIERS)).toBe(0);
    expect(tierPercent(6, TIERS)).toBe(0);
    expect(tierPercent(7, TIERS)).toBe(10);
    expect(tierPercent(27, TIERS)).toBe(10);
    expect(tierPercent(28, TIERS)).toBe(20);
    expect(tierPercent(90, TIERS)).toBe(20);
  });
});

describe('priceRental', () => {
  const base = { dailyPriceMinor: 5000, depositMinor: 20_000, commissionBps: 2000 };

  it('takes the discount off the owner\'s price and works out the commission on what is left', () => {
    const week = priceRental({ ...base, days: 7, tiers: TIERS });
    expect(week).toMatchObject({
      grossMinor: 35_000,
      longStayPercent: 10,
      longStayDiscountMinor: 3_500,
      subtotalMinor: 31_500,
      commissionMinor: 6_300,
      ownerShareMinor: 25_200,
      totalMinor: 51_500,
    });
    const month = priceRental({ ...base, days: 28, tiers: TIERS });
    expect(month).toMatchObject({ grossMinor: 140_000, longStayDiscountMinor: 28_000, subtotalMinor: 112_000, ownerShareMinor: 89_600 });
  });

  it('works out the weekend price first, then the long-rental discount, then the commission', () => {
    // A week from a Monday: 5 weekdays and 2 weekend days at +20%: 25,000 + 12,000 = 37,000.
    const week = priceRental({ ...base, days: 7, tiers: TIERS, startDate: '2026-12-21', weekendPercent: 20 });
    expect(week).toMatchObject({
      grossMinor: 37_000,
      weekendDays: 2,
      longStayDiscountMinor: 3_700,
      subtotalMinor: 33_300,
      commissionMinor: 6_660,
      ownerShareMinor: 26_640,
      totalMinor: 53_300,
    });
  });

  it('rounds the discount down to whole currency units', () => {
    // 10% of 33.33 a day for 7 days is 23.331, so 23.00 off.
    const odd = priceRental({ dailyPriceMinor: 3333, days: 7, depositMinor: 0, commissionBps: 2000, tiers: TIERS });
    expect(odd.longStayDiscountMinor).toBe(2300);
    expect(odd.longStayDiscountMinor % 100).toBe(0);
    // Too small to make a whole unit: no discount at all.
    const tiny = priceRental({ dailyPriceMinor: 100, days: 7, depositMinor: 0, commissionBps: 2000, tiers: { weeklyPercent: 1, monthlyPercent: 1 } });
    expect(tiny.longStayDiscountMinor).toBe(0);
  });

  it('gives exactly the plain price when there are no changes, or the rental is short', () => {
    for (const days of [1, 3, 6, 7, 28, 40]) {
      const plain = calculatePrice({ ...base, days });
      const none = priceRental({ ...base, days, tiers: NONE });
      expect(none).toMatchObject(plain);
      expect(none.longStayDiscountMinor).toBe(0);
      // A weekend change of zero, with a date, is also the plain price.
      expect(priceRental({ ...base, days, tiers: NONE, startDate: '2026-12-18', weekendPercent: 0 })).toMatchObject(plain);
    }
    expect(priceRental({ ...base, days: 6, tiers: TIERS })).toMatchObject(calculatePrice({ ...base, days: 6 }));
  });

  it('always has the owner\'s share and the commission adding up to the price', () => {
    for (const daily of [100, 3333, 5000, 12_345, 99_900]) {
      for (const days of [1, 3, 7, 10, 28, 45]) {
        for (const bps of [0, 1500, 2000]) {
          for (const weekendPercent of [-50, 0, 20, 100]) {
            const price = priceRental({
              dailyPriceMinor: daily,
              days,
              depositMinor: 1000,
              commissionBps: bps,
              tiers: { weeklyPercent: 7, monthlyPercent: 33 },
              startDate: '2026-12-18',
              weekendPercent,
            });
            expect(price.commissionMinor + price.ownerShareMinor).toBe(price.subtotalMinor);
            expect(price.subtotalMinor + price.longStayDiscountMinor).toBe(price.grossMinor);
            expect(price.totalMinor).toBe(price.subtotalMinor + 1000);
            expect(price.subtotalMinor).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

// File: backend/tests/unit/pricing-tiers.test.ts
// END OF FILE