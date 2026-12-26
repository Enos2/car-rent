// Project: Via Nostra
// File: frontend/app/admin/support/actions.ts
// Purpose: Answers a support message, or marks it as resolved without an answer.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function replySupportAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/support/${encodeURIComponent(field(formData, 'id'))}/reply`,
    body: { reply: field(formData, 'reply') },
    back: '/admin/support',
    notice: 'Your answer was sent.',
  });
}

export async function resolveSupportAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/support/${encodeURIComponent(field(formData, 'id'))}/resolve`,
    back: '/admin/support',
    notice: 'Marked as resolved.',
  });
}

// File: frontend/app/admin/support/actions.ts
// END OF FILE