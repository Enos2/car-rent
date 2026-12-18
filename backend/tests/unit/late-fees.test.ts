// Project: Via Nostra
// File: backend/tests/unit/late-fees.test.ts
// Purpose: Tests the late-return rules without a database: today in Nairobi (a few hours ahead
//          of UTC), the fee per late day in whole units, only a rental the renter still has
//          can be late, the days counted from the day after the due date, the fee that has
//          built up and the most that can be taken (never more than the deposit), and late
//          fees switched off.

import { describe, expect, it } from 'vitest';
import { lateFeeInfo, lateFeePerDayMinor, nairobiToday } from '../../src/late/fees.js';

describe('nairobiToday', () => {
  it('is the date in Nairobi, which is ahead of UTC', () => {
    expect(nairobiToday(Date.parse('2026-12-18T10:00:00Z'))).toBe('2026-12-18');
    expect(nairobiToday(Date.parse('2026-12-18T20:59:00Z'))).toBe('2026-12-18');
    expect(nairobiToday(Date.parse('2026-12-18T21:00:00Z'))).toBe('2026-12-19');
  });
});

describe('lateFeePerDayMinor', () => {
  it('is a percentage of the daily price in whole currency units', () => {
    expect(lateFeePerDayMinor(5000, 150)).toBe(7500);
    expect(lateFeePerDayMinor(5000, 100)).toBe(5000);
    expect(lateFeePerDayMinor(3333, 150)).toBe(5000);
    expect(lateFeePerDayMinor(5000, 150) % 100).toBe(0);
    expect(lateFeePerDayMinor(100, 10)).toBe(100);
  });

  it('is zero when late fees are switched off', () => {
    expect(lateFeePerDayMinor(5000, 0)).toBe(0);
  });
});

describe('lateFeeInfo', () => {
  const booking = { status: 'in_progress', endDate: '2026-12-10', dailyPriceMinor: 5000, depositMinor: 20_000 };

  it('is not late on the due day or before it', () => {
    expect(lateFeeInfo(booking, '2026-12-09', 150).lateDays).toBe(0);
    expect(lateFeeInfo(booking, '2026-12-10', 150)).toMatchObject({ lateDays: 0, accruedMinor: 0, maxChargeMinor: 0 });
  });

  it('counts each day after the due date', () => {
    expect(lateFeeInfo(booking, '2026-12-11', 150)).toMatchObject({
      lateDays: 1,
      feePerDayMinor: 7500,
      accruedMinor: 7500,
      maxChargeMinor: 7500,
    });
    expect(lateFeeInfo(booking, '2026-12-12', 150)).toMatchObject({ lateDays: 2, accruedMinor: 15_000, maxChargeMinor: 15_000 });
  });

  it('never takes more than the deposit', () => {
    expect(lateFeeInfo(booking, '2026-12-15', 150)).toMatchObject({ lateDays: 5, accruedMinor: 37_500, maxChargeMinor: 20_000 });
  });

  it('only a rental the renter still has can be late', () => {
    for (const status of ['confirmed', 'handed_over', 'completed', 'cancelled', 'pending_payment']) {
      expect(lateFeeInfo({ ...booking, status }, '2026-12-20', 150).lateDays).toBe(0);
    }
  });

  it('charges nothing when late fees are switched off', () => {
    expect(lateFeeInfo(booking, '2026-12-20', 0)).toMatchObject({ lateDays: 10, feePerDayMinor: 0, accruedMinor: 0, maxChargeMinor: 0 });
  });
});

// File: backend/tests/unit/late-fees.test.ts
// END OF FILE