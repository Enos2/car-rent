// Project: Via Nostra
// File: frontend/app/admin/payouts/actions.ts
// Purpose: The server-side logic behind the "Mark paid" button on the payouts page: it
//          sends the M-Pesa code of the money finance staff sent by hand (the API
//          requires it when the site uses M-Pesa), which marks the payout as paid.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function payPayoutWithCodeAction(formData: FormData): Promise<void> {
  const mpesaCode = field(formData, 'mpesaCode');
  await runApiAction({
    path: `/admin/payouts/${encodeURIComponent(field(formData, 'id'))}/pay`,
    ...(mpesaCode ? { body: { mpesaCode } } : {}),
    back: '/admin/payouts',
    notice: 'The payout was marked as paid.',
  });
}

// File: frontend/app/admin/payouts/actions.ts
// END OF FILE