// Project: Via Nostra
// File: backend/src/payments/reconcile.ts
// Purpose: A safety net for payments whose confirmation never arrived. Every so often it
//          asks the payment provider about payments that have waited more than 90
//          seconds (and less than 6 hours), and settles them the same way a callback
//          would. Without this, a customer could be charged while their booking quietly
//          expired.

import { pool } from '../db.js';
import { settlePayment } from './attempts.js';
import { getPaymentProvider } from './provider.js';

export async function reconcilePendingPayments(): Promise<number> {
  const provider = getPaymentProvider();
  if (!provider.queryStatus) {
    return 0;
  }

  const pending = await pool.query<{ reference: string; amountMinor: number; currency: string }>(
    `SELECT provider_reference AS reference, amount_minor AS "amountMinor", currency
     FROM payment_attempts
     WHERE provider = $1 AND status = 'pending' AND provider_reference IS NOT NULL
       AND created_at < now() - interval '90 seconds'
       AND created_at > now() - interval '6 hours'
     ORDER BY created_at LIMIT 25`,
    [provider.name],
  );

  let settled = 0;
  for (const row of pending.rows) {
    try {
      const event = await provider.queryStatus(row.reference, {
        amountMinor: row.amountMinor,
        currency: row.currency.trim(),
      });
      if (!event) {
        continue;
      }
      const result = await settlePayment(provider, event);
      if (result !== 'unknown' && result !== 'already_processed') {
        settled += 1;
      }
    } catch (error) {
      console.error('Could not check a pending payment:', error instanceof Error ? error.message : error);
    }
  }
  return settled;
}

// File: backend/src/payments/reconcile.ts
// END OF FILE