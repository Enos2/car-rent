// Project: Via Nostra
// File: frontend/app/admin/mfa-requests/actions.ts
// Purpose: The server-side logic behind the two-factor reset buttons for super admins:
//          approve a request (typing the person's email as a double check) or decline it
//          with a reason.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function approveMfaResetAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/mfa-requests/${encodeURIComponent(field(formData, 'id'))}/approve`,
    body: { confirmEmail: field(formData, 'confirmEmail') },
    back: '/admin/mfa-requests',
    notice: 'Approved. Their two-factor login is off and they were told to set it up again.',
  });
}

export async function rejectMfaResetAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/mfa-requests/${encodeURIComponent(field(formData, 'id'))}/reject`,
    body: { reason: field(formData, 'reason') },
    back: '/admin/mfa-requests',
    notice: 'The request was declined and the person was told.',
  });
}

// File: frontend/app/admin/mfa-requests/actions.ts
// END OF FILE