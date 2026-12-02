// Project: Via Nostra
// File: frontend/app/payment-actions.ts
// Purpose: The server-side logic behind the "simulate" buttons shown only for test
//          payments: they play the part of the payment provider, confirming or
//          declining the payment, so the whole flow can be tried without real money.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function simulateProviderAction(formData: FormData): Promise<void> {
  const reference = field(formData, 'reference');
  const bookingId = field(formData, 'bookingId');
  const decline = field(formData, 'result') === 'fail';
  await runApiAction({
    path: `/dev/payments/${encodeURIComponent(reference)}/${decline ? 'fail' : 'succeed'}`,
    back: `/bookings/${encodeURIComponent(bookingId)}`,
    notice: decline
      ? 'The test provider declined the payment.'
      : 'The test provider confirmed the payment.',
  });
}

// File: frontend/app/payment-actions.ts
// END OF FILE