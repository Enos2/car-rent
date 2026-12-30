// Project: Via Nostra
// File: frontend/app/bookings/[id]/agreement/page.tsx
// Purpose: The renter's or owner's copy of the rental agreement, so they can read it
//          before the hand-over and print it. Available once the booking is paid. The renter
//          can accept it online.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import AgreementSheet from '@/components/AgreementSheet';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { BookingResponse } from '@/lib/types';
import { acceptAgreementAction } from './actions';

export const metadata: Metadata = { title: 'Rental agreement' };

export default async function AgreementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { id } = await params;
  const { notice, error } = await searchParams;
  const { token, user } = await requireUser();
  const result = await apiRequest<BookingResponse>(`/bookings/${encodeURIComponent(id)}`, { token });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) {
      notFound();
    }
    return <div className="alert">{result.error.message}</div>;
  }
  const { booking } = result.data;
  if (booking.status === 'cancelled' || !booking.paidAt) {
    return (
      <div className="container page">
        <p className="hint">The agreement is ready once the booking is paid and not cancelled.</p>
      </div>
    );
  }
  const money = (amount: number): string => formatMoney(amount, booking.currency);

  const details: Array<[string, string]> = [
    ['Booking', booking.id],
    // The owner is not given the renter's full name here; it is on the hub's copy.
    ['Renter', user.id === booking.renterId ? user.fullName : 'As shown on the hub copy'],
    ['Owner', booking.ownerName],
    ['Car', `${booking.carMake} ${booking.carModel}, plate ${booking.plateNumber}`],
    ['Hub', `${booking.hubName}, ${booking.hubCity}`],
    ['Dates', `${formatDate(booking.startDate)} to ${formatDate(booking.endDate)} (${booking.days} ${booking.days === 1 ? 'day' : 'days'})`],
    ['Rental price', money(booking.subtotalMinor)],
    ['Refundable deposit', money(booking.depositMinor)],
  ];

  const state = await apiRequest<{ acceptedAt: string | null; currentVersion: string }>(
    `/bookings/${encodeURIComponent(id)}/agreement`,
    { token },
  );
  const acceptedAt = state.ok ? state.data.acceptedAt : null;
  if (acceptedAt) {
    details.push(['Accepted online', formatDateTime(acceptedAt)]);
  }
  const canAccept =
    state.ok &&
    !acceptedAt &&
    user.id === booking.renterId &&
    ['confirmed', 'handed_over', 'in_progress'].includes(booking.status);

  return (
    <div className="container page">
      <div className="no-print">
        <Flash notice={notice} error={error} />
      </div>
      <AgreementSheet details={details} />
      {canAccept ? (
        <form action={acceptAgreementAction} className="form-panel no-print">
          <input type="hidden" name="bookingId" value={booking.id} />
          <input type="hidden" name="version" value={state.data.currentVersion} />
          <label>
            <input type="checkbox" required /> I have read this agreement and I accept it.
          </label>
          <div className="actions">
            <button type="submit" className="btn">
              Accept the agreement
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

// File: frontend/app/bookings/[id]/agreement/page.tsx
// END OF FILE