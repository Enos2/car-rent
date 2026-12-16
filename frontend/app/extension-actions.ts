// Project: Via Nostra
// File: frontend/app/extension-actions.ts
// Purpose: The server-side logic behind the "Extend this rental" form: it sends the new
//          return date (and the M-Pesa phone number when the site uses M-Pesa) to the API
//          and brings the renter back to the extension page, which shows that the rental
//          was extended, or that the payment is waiting for the phone prompt.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { describeError, field, withMessage } from '@/lib/action-helpers';
import { getToken } from '@/lib/session';

export async function extendRentalAction(formData: FormData): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const bookingId = encodeURIComponent(field(formData, 'bookingId'));
  const newEnd = field(formData, 'newEnd');
  const phone = field(formData, 'phone');
  const page = `/bookings/${bookingId}/extend`;

  const result = await apiRequest<{ status: 'paid' | 'pending'; payment?: { instructions?: string } }>(
    `/bookings/${bookingId}/extend`,
    { method: 'POST', token, body: { newEndDate: newEnd, ...(phone ? { phone } : {}) } },
  );
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    redirect(withMessage(`${page}?newEnd=${encodeURIComponent(newEnd)}`, 'error', describeError(result.error)));
  }
  redirect(
    withMessage(
      page,
      'notice',
      result.data.status === 'paid'
        ? 'Your rental was extended. Enjoy the extra days.'
        : `${result.data.payment?.instructions ?? 'Payment started. We are waiting for the payment provider to confirm it.'} Please do not pay again.`,
    ),
  );
}

// File: frontend/app/extension-actions.ts
// END OF FILE