// Project: Via Nostra
// File: frontend/app/admin/support/actions.ts
// Purpose: Marks a support message as resolved.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function resolveSupportAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/support/${encodeURIComponent(field(formData, 'id'))}/resolve`,
    back: '/admin/support',
    notice: 'Marked as resolved.',
  });
}

// File: frontend/app/admin/support/actions.ts
// END OF FILE