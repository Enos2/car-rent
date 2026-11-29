// Project: Via Nostra
// File: backend/tests/unit/rules.test.ts
// Purpose: Tests the business rules that need no database: how a price and the
//          commission are worked out, how much a renter gets back when cancelling,
//          date arithmetic, and whether a car is ready to be submitted.

import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  calculatePrice,
  cancellationBreakdown,
  daysBetween,
} from '../../src/bookings/rules.js';
import { checkReadiness, daysAheadIso } from '../../src/cars/rules.js';

describe('calculatePrice', () => {
  it('works out the subtotal, commission, owner share and total', () => {
    expect(calculatePrice({ dailyPriceMinor: 5000, days: 3, depositMinor: 20000, commissionBps: 2000 })).toEqual({
      subtotalMinor: 15000,
      depositMinor: 20000,
      commissionMinor: 3000,
      ownerShareMinor: 12000,
      totalMinor: 35000,
    });
  });

  it('never loses or invents a cent when the commission does not divide evenly', () => {
    for (const dailyPriceMinor of [1, 333, 3333, 5000, 99_999]) {
      for (const days of [1, 3, 30]) {
        for (const commissionBps of [0, 1500, 2000, 5000]) {
          for (const depositMinor of [0, 20000]) {
            const price = calculatePrice({ dailyPriceMinor, days, depositMinor, commissionBps });
            expect(price.commissionMinor + price.ownerShareMinor).toBe(price.subtotalMinor);
            expect(price.ownerShareMinor).toBeGreaterThanOrEqual(0);
            expect(price.commissionMinor).toBeLessThanOrEqual(price.subtotalMinor);
            expect(price.totalMinor).toBe(price.subtotalMinor + depositMinor);
          }
        }
      }
    }
  });

  it('rounds the commission down in the owner\'s favour', () => {
    const price = calculatePrice({ dailyPriceMinor: 3333, days: 1, depositMinor: 0, commissionBps: 1500 });
    expect(price.commissionMinor).toBe(499);
    expect(price.ownerShareMinor).toBe(2834);
  });
});

describe('cancellationBreakdown', () => {
  const base = { subtotalMinor: 10000, depositMinor: 5000, commissionBps: 2000, startDate: '2026-12-10' };

  it('gives a full refund more than 48 hours before the start', () => {
    const result = cancellationBreakdown({ ...base, by: 'renter', now: new Date('2026-12-01T12:00:00Z') });
    expect(result.policy).toBe('full_refund');
    expect(result.refundMinor).toBe(15000);
    expect(result.keptMinor).toBe(0);
    expect(result.ownerCompMinor).toBe(0);
  });

  it('counts exactly 48 hours as a full refund', () => {
    const result = cancellationBreakdown({ ...base, by: 'renter', now: new Date('2026-12-08T00:00:00Z') });
    expect(result.policy).toBe('full_refund');
  });

  it('refunds the deposit and half the rental closer to the start', () => {
    const result = cancellationBreakdown({ ...base, by: 'renter', now: new Date('2026-12-09T12:00:00Z') });
    expect(result.policy).toBe('half_refund');
    expect(result.refundMinor).toBe(10000);
    expect(result.keptMinor).toBe(5000);
    expect(result.commissionOnKeptMinor).toBe(1000);
    expect(result.ownerCompMinor).toBe(4000);
  });

  it('refunds only the deposit once the rental has started', () => {
    const result = cancellationBreakdown({ ...base, by: 'renter', now: new Date('2026-12-10T05:00:00Z') });
    expect(result.policy).toBe('no_refund');
    expect(result.refundMinor).toBe(5000);
    expect(result.keptMinor).toBe(10000);
    expect(result.commissionOnKeptMinor).toBe(2000);
    expect(result.ownerCompMinor).toBe(8000);
  });

  it('always refunds everything when the owner or staff cancel', () => {
    for (const by of ['owner', 'staff'] as const) {
      const result = cancellationBreakdown({ ...base, by, now: new Date('2026-12-10T05:00:00Z') });
      expect(result.refundMinor).toBe(15000);
      expect(result.keptMinor).toBe(0);
    }
  });

  it('accounts for every cent in every case', () => {
    const times = ['2026-12-01T12:00:00Z', '2026-12-09T12:00:00Z', '2026-12-10T05:00:00Z'];
    for (const by of ['renter', 'owner', 'staff'] as const) {
      for (const time of times) {
        const result = cancellationBreakdown({ ...base, by, now: new Date(time) });
        expect(result.refundMinor + result.keptMinor).toBe(base.subtotalMinor + base.depositMinor);
        expect(result.commissionOnKeptMinor + result.ownerCompMinor).toBe(result.keptMinor);
      }
    }
  });
});

describe('date helpers', () => {
  it('counts the days between two dates', () => {
    expect(daysBetween('2026-12-01', '2026-12-04')).toBe(3);
    expect(daysBetween('2026-02-28', '2026-03-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('adds days across month, year and leap-year boundaries', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-02-27', 2)).toBe('2026-03-01');
    expect(addDaysIso('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('checkReadiness', () => {
  const goodDocuments = [
    { docType: 'logbook', expiresOn: null },
    { docType: 'registration', expiresOn: null },
    { docType: 'insurance', expiresOn: daysAheadIso(60) },
  ];

  it('accepts a car with all documents, valid insurance and enough photos', () => {
    expect(checkReadiness(goodDocuments, 3)).toEqual({ ready: true, problems: [] });
  });

  it('lists every missing document and the missing photos', () => {
    const result = checkReadiness([], 0);
    expect(result.ready).toBe(false);
    expect(result.problems).toHaveLength(4);
  });

  it('rejects insurance that expires within 30 days', () => {
    const soon = [
      { docType: 'logbook', expiresOn: null },
      { docType: 'registration', expiresOn: null },
      { docType: 'insurance', expiresOn: daysAheadIso(10) },
    ];
    const result = checkReadiness(soon, 3);
    expect(result.ready).toBe(false);
    expect(result.problems.join(' ')).toContain('Insurance');
  });

  it('needs at least three photos', () => {
    expect(checkReadiness(goodDocuments, 2).ready).toBe(false);
  });
});

// File: backend/tests/unit/rules.test.ts
// END OF FILE