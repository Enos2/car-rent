// Project: Via Nostra
// File: backend/tests/unit/pricing-tiers.test.ts
// Purpose: Tests the price of a rental with long-rental discounts without a database: no
//          discount below 7 days, the weekly discount from 7 days, the monthly from 28, the
//          discount rounded down to whole currency units, the commission worked out on what
//          is left, the owner's share and the commission always adding up to the price, and
//          that a car with no discounts gets exactly the same numbers as the plain price.

import { describe, expect, it } from 'vitest';
import { calculatePrice } from '../../src/bookings/rules.js';
import { priceRental, tierPercent } from '../../src/pricing/tiers.js';

const TIERS = { weeklyPercent: 10, monthlyPercent: 20 };
const NONE = { weeklyPercent: 0, monthlyPercent: 0 };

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

  it('rounds the discount down to whole currency units', () => {
    // 10% of 33.33 a day for 7 days is 23.331, so 23.00 off.
    const odd = priceRental({ dailyPriceMinor: 3333, days: 7, depositMinor: 0, commissionBps: 2000, tiers: TIERS });
    expect(odd.longStayDiscountMinor).toBe(2300);
    expect(odd.longStayDiscountMinor % 100).toBe(0);
    // Too small to make a whole unit: no discount at all.
    const tiny = priceRental({ dailyPriceMinor: 100, days: 7, depositMinor: 0, commissionBps: 2000, tiers: { weeklyPercent: 1, monthlyPercent: 1 } });
    expect(tiny.longStayDiscountMinor).toBe(0);
  });

  it('gives exactly the plain price when there are no discounts, or the rental is short', () => {
    for (const days of [1, 3, 6, 7, 28, 40]) {
      const plain = calculatePrice({ ...base, days });
      const none = priceRental({ ...base, days, tiers: NONE });
      expect(none).toMatchObject(plain);
      expect(none.longStayDiscountMinor).toBe(0);
    }
    expect(priceRental({ ...base, days: 6, tiers: TIERS })).toMatchObject(calculatePrice({ ...base, days: 6 }));
  });

  it('always has the owner\'s share and the commission adding up to the price', () => {
    for (const daily of [100, 3333, 5000, 12_345, 99_900]) {
      for (const days of [1, 7, 10, 28, 45]) {
        for (const bps of [0, 1500, 2000]) {
          const price = priceRental({ dailyPriceMinor: daily, days, depositMinor: 1000, commissionBps: bps, tiers: { weeklyPercent: 7, monthlyPercent: 33 } });
          expect(price.commissionMinor + price.ownerShareMinor).toBe(price.subtotalMinor);
          expect(price.subtotalMinor + price.longStayDiscountMinor).toBe(price.grossMinor);
          expect(price.totalMinor).toBe(price.subtotalMinor + 1000);
          expect(price.subtotalMinor).toBeGreaterThan(0);
        }
      }
    }
  });
});

// File: backend/tests/unit/pricing-tiers.test.ts
// END OF FILE