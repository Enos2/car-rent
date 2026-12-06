// Project: Via Nostra
// File: frontend/app/admin/refunds/actions.ts
// Purpose: The server-side logic behind the "I sent it" button for M-Pesa refunds: it
//          sends the M-Pesa code of the money finance staff sent by hand, which marks the
//          refund as sent and tells the renter.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function markRefundSentAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/refunds/${encodeURIComponent(field(formData, 'id'))}/sent`,
    body: { mpesaCode: field(formData, 'mpesaCode') },
    back: '/admin/refunds',
    notice: 'Marked as sent. The renter was told.',
  });
}

// File: frontend/app/admin/refunds/actions.ts
// END OF FILE