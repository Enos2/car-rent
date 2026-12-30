// Project: Via Nostra
// File: frontend/app/bookings/[id]/layout.tsx
// Purpose: Adds links to the rental agreement and to help with a problem on the road to
//          the pages of a booking, and reminds the renter to accept the agreement.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { apiRequest } from '@/lib/api';
import { getCurrentUser, getToken } from '@/lib/session';
import type { BookingResponse } from '@/lib/types';

// True for the renter of a paid booking, still to come or under way, not yet accepted.
async function needsAcceptance(id: string): Promise<boolean> {
  const token = await getToken();
  const user = await getCurrentUser();
  if (!token || !user) {
    return false;
  }
  const path = `/bookings/${encodeURIComponent(id)}`;
  const [booking, agreement] = await Promise.all([
    apiRequest<BookingResponse>(path, { token }),
    apiRequest<{ acceptedAt: string | null }>(`${path}/agreement`, { token }),
  ]);
  return (
    booking.ok &&
    agreement.ok &&
    !agreement.data.acceptedAt &&
    booking.data.booking.renterId === user.id &&
    ['confirmed', 'handed_over', 'in_progress'].includes(booking.data.booking.status)
  );
}

export default async function BookingLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const remind = await needsAcceptance(id);
  return (
    <>
      <p className="container hint no-print" style={{ marginTop: 16, marginBottom: 0 }}>
        <Link href={`/bookings/${encodeURIComponent(id)}/agreement`}>Rental agreement</Link>
        {remind ? <strong> (please read and accept it)</strong> : null}
        {' · '}
        <Link href={`/bookings/${encodeURIComponent(id)}/roadside`}>Problem on the road?</Link>
      </p>
      {children}
    </>
  );
}

// File: frontend/app/bookings/[id]/layout.tsx
// END OF FILE