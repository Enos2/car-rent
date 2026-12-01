// Project: Via Nostra
// File: frontend/app/owner/promotion-actions.ts
// Purpose: The server-side logic behind the owner's promotion buttons: promote a live
//          car with a headline and message, and end a promotion early.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function createPromotionAction(formData: FormData): Promise<void> {
  const body = field(formData, 'body');
  await runApiAction({
    path: '/promotions',
    body: {
      carId: field(formData, 'carId'),
      headline: field(formData, 'headline'),
      days: Number(field(formData, 'days') || '7'),
      ...(body ? { body } : {}),
    },
    back: '/owner/promotions',
    notice: 'Your promotion is live in the feed.',
  });
}

export async function removePromotionAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/promotions/${encodeURIComponent(field(formData, 'id'))}/remove`,
    back: '/owner/promotions',
    notice: 'The promotion was removed from the feed.',
  });
}

// File: frontend/app/owner/promotion-actions.ts
// END OF FILE