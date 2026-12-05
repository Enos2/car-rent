// Project: Via Nostra
// File: backend/tests/unit/receipt-pdf.test.ts
// Purpose: Tests that a receipt and an earnings statement are drawn as real PDF files,
//          including with long names and a test payment, without needing a database.

import { describe, expect, it } from 'vitest';
import type { Receipt } from '../../src/receipts/data.js';
import { formatMoney } from '../../src/receipts/data.js';
import { renderReceiptPdf } from '../../src/receipts/pdf.js';

const RECEIPT: Receipt = {
  kind: 'payment',
  number: 'VN-001001',
  issuedAt: new Date('2026-12-01T09:00:00Z'),
  currency: 'KES',
  party: { label: 'Received from', name: 'Wanjiru Kamau' },
  booking: {
    id: 'b1',
    car: 'Toyota Corolla',
    plateNumber: 'KDA 123A',
    startDate: '2026-12-10',
    endDate: '2026-12-13',
    days: 3,
    hubName: 'Westlands Hub',
    hubAddress: 'Waiyaki Way',
    hubCity: 'Nairobi',
  },
  lines: [
    { label: 'Rental, 3 days', amountMinor: 1500000 },
    { label: 'Refundable deposit', amountMinor: 2000000 },
  ],
  totalLabel: 'Total paid',
  totalMinor: 3500000,
  payment: { method: 'M-Pesa', code: 'QGH7TEST01' },
  notes: ['The deposit is refundable.'],
};

describe('renderReceiptPdf', () => {
  it('draws a payment receipt as a PDF file', async () => {
    const pdf = await renderReceiptPdf(RECEIPT);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('draws an earnings statement, a test payment and very long names without failing', async () => {
    const statement = await renderReceiptPdf({
      ...RECEIPT,
      kind: 'owner_statement',
      party: { label: 'Statement for', name: 'A'.repeat(300) },
      lines: [{ label: 'Via Nostra commission (20%)', amountMinor: -300000 }],
      payment: null,
    });
    expect(statement.subarray(0, 4).toString()).toBe('%PDF');

    const test = await renderReceiptPdf({ ...RECEIPT, payment: { method: 'Test payment (no real money)', code: null } });
    expect(test.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('formatMoney', () => {
  it('writes shillings with their code and two decimals', () => {
    expect(formatMoney(1500000, 'KES')).toContain('15,000.00');
    expect(formatMoney(1500000, 'KES')).toContain('KES');
  });
});

// File: backend/tests/unit/receipt-pdf.test.ts
// END OF FILE