// Project: Via Nostra
// File: backend/tests/unit/trips-summary.test.ts
// Purpose: Tests the summary of a renter's trips without a database: finished trips count and add
//          their days and cost, cancelled trips are counted apart and add only the fee that was
//          kept, a trip still under way is counted but its cost (the held deposit) is not yet spent,
//          costs of different currencies are kept apart, and a year with no trips is empty.

import { describe, expect, it } from 'vitest';
import { summarizeTrips } from '../../src/trips/routes.js';
import type { Trip } from '../../src/trips/routes.js';

function trip(overrides: Partial<Trip>): Trip {
  return {
    id: 'trip',
    startDate: '2026-03-10',
    endDate: '2026-03-12',
    days: 2,
    status: 'completed',
    carMake: 'Toyota',
    carModel: 'Corolla',
    plate: 'KDA 123A',
    hubCity: 'Nairobi',
    currency: 'KES',
    paidMinor: 1_300_000,
    refundedMinor: 1_000_000,
    costMinor: 300_000,
    settled: true,
    ...overrides,
  };
}

describe('summarizeTrips', () => {
  it('is empty for a year with no trips', () => {
    expect(summarizeTrips([])).toEqual({ trips: 0, days: 0, cancelled: 0, underWay: 0, spent: [] });
  });

  it('counts finished trips, their days and what they cost', () => {
    const summary = summarizeTrips([trip({}), trip({ id: 'b', days: 3, costMinor: 450_000 })]);
    expect(summary).toEqual({ trips: 2, days: 5, cancelled: 0, underWay: 0, spent: [{ currency: 'KES', amountMinor: 750_000 }] });
  });

  it('counts a cancelled trip apart and adds only what was kept', () => {
    const summary = summarizeTrips([trip({}), trip({ id: 'c', status: 'cancelled', days: 4, costMinor: 50_000 })]);
    expect(summary).toMatchObject({ trips: 1, days: 2, cancelled: 1, underWay: 0 });
    expect(summary.spent).toEqual([{ currency: 'KES', amountMinor: 350_000 }]);
  });

  it('counts a trip under way but does not count its held deposit as spent', () => {
    const summary = summarizeTrips([
      trip({}),
      trip({ id: 'u', status: 'in_progress', settled: false, paidMinor: 2_500_000, refundedMinor: 0, costMinor: 2_500_000 }),
    ]);
    expect(summary).toMatchObject({ trips: 2, underWay: 1 });
    expect(summary.spent).toEqual([{ currency: 'KES', amountMinor: 300_000 }]);
  });

  it('keeps currencies apart', () => {
    const summary = summarizeTrips([trip({}), trip({ id: 'usd', currency: 'USD', costMinor: 5_000 })]);
    expect(summary.spent).toEqual([
      { currency: 'KES', amountMinor: 300_000 },
      { currency: 'USD', amountMinor: 5_000 },
    ]);
  });
});

// File: backend/tests/unit/trips-summary.test.ts
// END OF FILE