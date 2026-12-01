// Project: Via Nostra
// File: frontend/app/admin/promotions/actions.ts
// Purpose: The server-side logic behind the staff buttons for promotions: hide a
//          promotion (with a reason the owner will read) and restore a hidden one.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function hidePromotionAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/promotions/${encodeURIComponent(field(formData, 'id'))}/hide`,
    body: { reason: field(formData, 'reason') },
    back: '/admin/promotions',
    notice: 'Promotion hidden. The owner was told.',
  });
}

export async function showPromotionAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/admin/promotions/${encodeURIComponent(field(formData, 'id'))}/show`,
    back: '/admin/promotions?status=hidden',
    notice: 'Promotion restored.',
  });
}

// File: frontend/app/admin/promotions/actions.ts
// END OF FILE