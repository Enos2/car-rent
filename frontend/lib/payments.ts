// Project: Via Nostra
// File: frontend/lib/payments.ts
// Purpose: The shape of the payment information shown on a booking page: which payment
//          provider is in use (so the page knows whether to ask for an M-Pesa phone
//          number), and whether the renter's payment is waiting for the provider,
//          failed, or is being checked.

import type { BookingResponse } from './types';

export type PaymentAttemptInfo = {
  reference: string | null;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded_late' | 'needs_review';
  amountMinor: number;
  currency: string;
  failureReason: string | null;
  createdAt: string;
  testMode: boolean;
};

export type BookingPageData = BookingResponse & {
  paymentAttempt: PaymentAttemptInfo | null;
  payment?: { provider: string };
};

// File: frontend/lib/payments.ts
// END OF FILE