// Project: Via Nostra
// File: frontend/app/admin/bookings/[id]/agreement/page.tsx
// Purpose: The staff copy of the rental agreement for one booking, filled in from the
//          booking, to print and have signed at hand-over.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import AgreementSheet from '@/components/AgreementSheet';
import { apiRequest } from '@/lib/api';
import { formatDate, formatDateTime, formatMoney } from '@/lib/format';
import { requireStaff } from '@/lib/session';
import type { AdminBooking } from '@/lib/types';

export const metadata: Metadata = { title: 'Rental agreement' };

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { token } = await requireStaff('bookings.read');
  const result = await apiRequest<{ booking: AdminBooking }>(`/admin/bookings/${encodeURIComponent(id)}`, { token });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) {
      notFound();
    }
    return <div className="alert">{result.error.message}</div>;
  }
  const { booking } = result.data;
  const money = (amount: number): string => formatMoney(amount, booking.currency);

  const details: Array<[string, string]> = [
    ['Booking', booking.id],
    ['Renter', `${booking.renterName} (${booking.renterEmail})`],
    ['Owner', booking.ownerName],
    ['Car', `${booking.carMake} ${booking.carModel}, plate ${booking.plateNumber}`],
    ['Hub', `${booking.hubName}, ${booking.hubCity}`],
    ['Dates', `${formatDate(booking.startDate)} to ${formatDate(booking.endDate)} (${booking.days} ${booking.days === 1 ? 'day' : 'days'})`],
    ['Rental price', money(booking.subtotalMinor)],
    ['Refundable deposit', money(booking.depositMinor)],
  ];

  const state = await apiRequest<{ acceptedAt: string | null }>(`/bookings/${encodeURIComponent(id)}/agreement`, { token });
  if (state.ok) {
    details.push(['Accepted online', state.data.acceptedAt ? formatDateTime(state.data.acceptedAt) : 'Not yet']);
  }

  return <AgreementSheet details={details} />;
}

// File: frontend/app/admin/bookings/[id]/agreement/page.tsx
// END OF FILE