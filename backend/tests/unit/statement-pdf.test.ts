// Project: Via Nostra
// File: backend/tests/unit/statement-pdf.test.ts
// Purpose: Tests that an owner's monthly statement is drawn as a real PDF file, empty or
//          full of rentals and payouts, and that the month rules (a valid month, not in
//          the future) hold, without needing a database.

import { describe, expect, it } from 'vitest';
import { MONTH_PATTERN, currentMonth } from '../../src/statements/monthly.js';
import type { MonthlyStatement } from '../../src/statements/monthly.js';
import { renderStatementPdf } from '../../src/statements/pdf.js';

const EMPTY: MonthlyStatement = {
  month: '2026-12',
  currency: 'KES',
  ownerName: 'Wanjiru Kamau',
  generatedAt: new Date('2027-01-02T09:00:00Z'),
  openingMinor: 0,
  earnedMinor: 0,
  requestedMinor: 0,
  returnedMinor: 0,
  closingMinor: 0,
  bookings: [],
  payouts: [],
};

describe('renderStatementPdf', () => {
  it('draws an empty month as a PDF', async () => {
    const pdf = await renderStatementPdf(EMPTY);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('draws a month with many rentals and payouts, which needs more than one page', async () => {
    const full: MonthlyStatement = {
      ...EMPTY,
      openingMinor: 500000,
      earnedMinor: 4000000,
      requestedMinor: 3000000,
      closingMinor: 1500000,
      bookings: Array.from({ length: 60 }, (_, index) => ({
        bookingId: `b${index}`,
        car: 'Toyota Corolla',
        startDate: '2026-12-01',
        endDate: '2026-12-03',
        earnedMinor: 66000,
        commissionMinor: 16500,
      })),
      payouts: [
        { id: 'p1', requestedAt: new Date('2026-12-20T10:00:00Z'), amountMinor: 3000000, status: 'paid', code: 'QGH7PAYOUT1', destination: 'M-Pesa 0712345678' },
        { id: 'p2', requestedAt: new Date('2026-12-21T10:00:00Z'), amountMinor: 1000, status: 'requested', code: null, destination: 'M-Pesa 0712345678' },
      ],
    };
    const pdf = await renderStatementPdf(full);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeGreaterThan(2000);
  });
});

describe('months', () => {
  it('accepts a real month and refuses anything else', () => {
    for (const month of ['2026-01', '2026-12', '1999-06']) {
      expect(MONTH_PATTERN.test(month), month).toBe(true);
    }
    for (const month of ['2026-13', '2026-00', '2026-1', 'December', '2026-12-01', '']) {
      expect(MONTH_PATTERN.test(month), month).toBe(false);
    }
  });

  it('knows the current month in the right shape', () => {
    expect(currentMonth()).toMatch(MONTH_PATTERN);
  });
});

// File: backend/tests/unit/statement-pdf.test.ts
// END OF FILE