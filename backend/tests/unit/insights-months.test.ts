// Project: Via Nostra
// File: backend/tests/unit/insights-months.test.ts
// Purpose: Tests the list of months for the owner's earnings chart: the right months in the
//          right order, across a year change, in Nairobi time (a few hours ahead of UTC),
//          and one month for one.

import { describe, expect, it } from 'vitest';
import { lastMonths } from '../../src/insights/months.js';

describe('lastMonths', () => {
  it('lists the months oldest first, ending with this month', () => {
    expect(lastMonths(3, Date.parse('2026-12-15T09:00:00Z'))).toEqual(['2026-10', '2026-11', '2026-12']);
  });

  it('crosses a year change', () => {
    expect(lastMonths(4, Date.parse('2027-02-10T09:00:00Z'))).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(lastMonths(12, Date.parse('2027-01-01T12:00:00Z'))[0]).toBe('2026-02');
  });

  it('follows Nairobi time: late on the last day of a month in UTC is already next month there', () => {
    expect(lastMonths(1, Date.parse('2026-12-31T22:30:00Z'))).toEqual(['2027-01']);
    expect(lastMonths(1, Date.parse('2026-12-31T20:30:00Z'))).toEqual(['2026-12']);
  });

  it('gives one month for one', () => {
    expect(lastMonths(1, Date.parse('2026-06-15T09:00:00Z'))).toEqual(['2026-06']);
  });
});

// File: backend/tests/unit/insights-months.test.ts
// END OF FILE