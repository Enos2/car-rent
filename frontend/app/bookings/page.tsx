// Project: Via Nostra
// File: frontend/app/bookings/page.tsx
// Purpose: The renter's list of bookings, newest first: each with its car, dates, status and price,
//          opening the booking where they pay, confirm receipt, extend or cancel. It links to the
//          summary of their trips and to their availability alerts.

import type { Metadata } from 'next';
import Link from 'next/link';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { BOOKING_STATUS, firstParam, formatDate, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'My bookings' };

type MyBooking = {
  id: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  days: number;
  status: keyof typeof BOOKING_STATUS;
  currency: string;
  subtotalMinor: number;
  depositMinor: number;
};

export default async function BookingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { token } = await requireUser();
  const query = await searchParams;
  const result = await apiRequest<{ items: MyBooking[] }>('/bookings/mine?limit=50', { token });

  return (
    <div className="container page">
      <div className="section-head">
        <h1>My bookings</h1>
        <div className="actions">
          <Link href="/trips" className="btn btn-ghost btn-small">
            My trips summary
          </Link>
          <Link href="/alerts" className="btn btn-ghost btn-small">
            My availability alerts
          </Link>
          <Link href="/favourites" className="btn btn-ghost btn-small">
            Saved cars
          </Link>
        </div>
      </div>

      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>You have no bookings yet. Browse cars to book one.</p>
          <Link href="/cars" className="btn btn-primary">
            Find a car
          </Link>
        </div>
      ) : (
        <div className="row-list">
          {result.data.items.map((booking) => {
            const status = BOOKING_STATUS[booking.status];
            return (
              <Link
                key={booking.id}
                href={`/bookings/${booking.id}`}
                className="row-card"
                style={{ textDecoration: 'none', color: 'inherit' }}
              >
                <div>
                  <strong>
                    {booking.carMake} {booking.carModel}
                  </strong>
                  <p>
                    {formatDate(booking.startDate)} to {formatDate(booking.endDate)} ({booking.days}{' '}
                    {booking.days === 1 ? 'day' : 'days'})
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={status?.badge ?? 'badge'}>{status?.label ?? booking.status}</span>
                  <p>{formatMoney(booking.subtotalMinor + booking.depositMinor, booking.currency)}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/bookings/page.tsx
// END OF FILE