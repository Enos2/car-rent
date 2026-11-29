// Project: Via Nostra
// File: frontend/app/owner/review-actions.ts
// Purpose: The server-side logic for an owner rating a renter after a completed
//          rental. The rating and comment go to the backend, and the owner returns to
//          their bookings page.

'use server';

import { redirect } from 'next/navigation';
import { field, runApiAction, withMessage } from '@/lib/action-helpers';

export async function submitOwnerReviewAction(formData: FormData): Promise<void> {
  const bookingId = field(formData, 'bookingId');
  const rating = Number(field(formData, 'rating'));
  const comment = field(formData, 'comment');
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    redirect(withMessage('/owner/bookings', 'error', 'Please choose a rating from 1 to 5.'));
  }
  await runApiAction({
    path: `/bookings/${encodeURIComponent(bookingId)}/review`,
    body: { rating, ...(comment ? { comment } : {}) },
    back: '/owner/bookings',
    notice: 'Thank you. Your review of the renter was saved.',
  });
}

// File: frontend/app/owner/review-actions.ts
// END OF FILE