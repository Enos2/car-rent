// Project: Via Nostra
// File: frontend/app/admin/insurance/actions.ts
// Purpose: The server-side logic behind the staff buttons on the insurance renewals page:
//          approve a renewal (which puts a paused car back live) or refuse it with a
//          reason the owner will read.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function approveRenewalAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/insurance-renewals/${encodeURIComponent(field(formData, 'id'))}/approve`,
    back: '/admin/insurance',
    notice: 'Approved. The car\'s insurance record is updated, and a paused car is live again.',
  });
}

export async function rejectRenewalAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/insurance-renewals/${encodeURIComponent(field(formData, 'id'))}/reject`,
    body: { reason: field(formData, 'reason') },
    back: '/admin/insurance',
    notice: 'Refused. The owner was told why.',
  });
}

// File: frontend/app/admin/insurance/actions.ts
// END OF FILE