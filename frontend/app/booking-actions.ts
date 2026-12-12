// Project: Via Nostra
// File: frontend/app/booking-actions.ts
// Purpose: The server-side logic behind the booking buttons: create a booking (with an
//          optional discount code, saying how much it saved), pay (with the M-Pesa phone
//          number when the site uses M-Pesa, and telling whether the payment is
//          confirmed at once or is waiting for the payment provider), confirm that the car
//          was received, and cancel. Each talks to the backend and then sends the person
//          back to their booking page with a message.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import type { ApiError } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { getToken } from '@/lib/session';

export type BookingFormState =
  | { message?: string; values?: { startDate: string; endDate: string; promoCode: string } }
  | undefined;

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '').trim();
}

function describe(error: ApiError): string {
  const issue = error.issues?.[0];
  return issue ? `${issue.field}: ${issue.message}` : error.message;
}

export async function createBookingAction(
  _previous: BookingFormState,
  formData: FormData,
): Promise<BookingFormState> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }

  const carId = field(formData, 'carId');
  const startDate = field(formData, 'startDate');
  const endDate = field(formData, 'endDate');
  const promoCode = field(formData, 'promoCode').toUpperCase();
  const values = { startDate, endDate, promoCode };
  if (!startDate || !endDate) {
    return { message: 'Please choose both dates.', values };
  }

  const result = await apiRequest<{ booking: { id: string; currency: string; discountMinor?: number } }>('/bookings', {
    method: 'POST',
    token,
    body: { carId, startDate, endDate, ...(promoCode ? { promoCode } : {}) },
  });
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    return { message: describe(result.error), values };
  }

  const { id, currency, discountMinor } = result.data.booking;
  if (discountMinor && discountMinor > 0) {
    redirect(
      `/bookings/${id}?notice=${encodeURIComponent(
        `Discount code applied: you save ${formatMoney(discountMinor, currency)}.`,
      )}`,
    );
  }
  redirect(`/bookings/${id}`);
}

export async function payBookingAction(formData: FormData): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const id = encodeURIComponent(field(formData, 'bookingId'));
  const phone = field(formData, 'phone');
  const result = await apiRequest<{ payment?: { status?: string; instructions?: string } }>(`/bookings/${id}/pay`, {
    method: 'POST',
    token,
    ...(phone ? { body: { phone } } : {}),
  });
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    redirect(`/bookings/${id}?error=${encodeURIComponent(describe(result.error))}`);
  }

  const waiting = result.data.payment?.status === 'pending';
  redirect(
    `/bookings/${id}?notice=${encodeURIComponent(
      waiting
        ? (result.data.payment?.instructions ??
            'Payment started. We are waiting for the payment provider to confirm it.') +
            ' Please do not pay again.'
        : 'Payment received. Your booking is confirmed.',
    )}`,
  );
}

async function runStep(
  bookingId: string,
  step: 'confirm-receipt' | 'cancel',
  body: unknown,
  notice: string,
): Promise<never> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const id = encodeURIComponent(bookingId);
  const result = await apiRequest(`/bookings/${id}/${step}`, { method: 'POST', token, body });
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    redirect(`/bookings/${id}?error=${encodeURIComponent(describe(result.error))}`);
  }
  redirect(`/bookings/${id}?notice=${encodeURIComponent(notice)}`);
}

export async function confirmReceiptAction(formData: FormData): Promise<void> {
  await runStep(
    field(formData, 'bookingId'),
    'confirm-receipt',
    undefined,
    'Thank you. The owner has been paid and your rental is under way.',
  );
}

export async function cancelBookingAction(formData: FormData): Promise<void> {
  await runStep(
    field(formData, 'bookingId'),
    'cancel',
    { reason: field(formData, 'reason') },
    'Your booking was cancelled.',
  );
}

// File: frontend/app/booking-actions.ts
// END OF FILE