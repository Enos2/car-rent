// Project: Via Nostra
// File: backend/tests/unit/promo-discount.test.ts
// Purpose: Tests the discount arithmetic without a database: percentages and fixed
//          amounts, the cap that leaves Via Nostra's commission above zero (so the
//          owner's share never changes), rounding down to whole currency units, and that
//          no combination of numbers can ever produce a discount larger than the
//          commission or the rental.

import { describe, expect, it } from 'vitest';
import { computeDiscountMinor } from '../../src/promocodes/evaluate.js';

const percent = (percentBps: number, grossSubtotalMinor: number, commissionMinor: number) =>
  computeDiscountMinor({ kind: 'percent', percentBps, amountMinor: null, grossSubtotalMinor, commissionMinor });
const fixed = (amountMinor: number, grossSubtotalMinor: number, commissionMinor: number) =>
  computeDiscountMinor({ kind: 'fixed', percentBps: null, amountMinor, grossSubtotalMinor, commissionMinor });

describe('discount amounts', () => {
  it('takes a percentage off the rental, rounded down to whole units', () => {
    expect(percent(1500, 5000, 1000)).toBe(700); // 750 rounded down
    expect(percent(1500, 150_000, 30_000)).toBe(22_500);
    expect(percent(500, 150_000, 30_000)).toBe(7_500);
  });

  it('takes a fixed amount off, and never more than the rental', () => {
    expect(fixed(30_000, 150_000, 30_000)).toBe(29_900 - (29_900 % 100));
    expect(fixed(300, 5000, 1000)).toBe(300);
    expect(fixed(99_999_900, 5000, 5000)).toBeLessThanOrEqual(5000);
  });

  it('never takes the commission to zero, so the owner is always paid in full', () => {
    expect(fixed(500_000, 5000, 1000)).toBe(900);
    expect(percent(5000, 5000, 1000)).toBe(900);
    expect(fixed(500_000, 100_000, 100)).toBe(0);
    expect(fixed(500_000, 100_000, 0)).toBe(0);
  });

  it('gives nothing when there is nothing to take', () => {
    expect(percent(0, 5000, 1000)).toBe(0);
    expect(fixed(0, 5000, 1000)).toBe(0);
    expect(percent(1500, 0, 0)).toBe(0);
  });

  it('is a whole number of units and below the commission, for any numbers', () => {
    for (const gross of [100, 5000, 12_345, 150_000, 999_900]) {
      for (const commission of [1, 99, 100, 1000, 25_000, 150_000]) {
        for (const value of [100, 700, 5000, 100_000]) {
          const byFixed = fixed(value, gross, commission);
          const byPercent = percent(value % 5000 || 1, gross, commission);
          for (const discount of [byFixed, byPercent]) {
            expect(discount % 100).toBe(0);
            expect(discount).toBeGreaterThanOrEqual(0);
            expect(discount).toBeLessThan(Math.max(commission, 1));
            expect(discount).toBeLessThanOrEqual(gross);
          }
        }
      }
    }
  });
});

// File: backend/tests/unit/promo-discount.test.ts
// END OF FILE