// Project: Via Nostra
// File: frontend/app/disputes/page.tsx
// Purpose: The disputes page for renters and owners: the rentals you can report a
//          problem on, and all your disputes with their status.

import type { Metadata } from 'next';
import Link from 'next/link';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { DISPUTE_CATEGORY_LABELS, DISPUTE_STATUS } from '@/lib/engage';
import type { EligibleBooking, UserDisputeItem } from '@/lib/engage';
import { BOOKING_STATUS, firstParam, formatDate, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { BookingStatus } from '@/lib/types';

export const metadata: Metadata = { title: 'Disputes' };

export default async function DisputesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;

  const [eligible, mine] = await Promise.all([
    apiRequest<{ items: EligibleBooking[] }>('/disputes/eligible', { token }),
    apiRequest<{ items: UserDisputeItem[] }>('/disputes/mine?limit=50', { token }),
  ]);

  return (
    <div className="container page" style={{ maxWidth: 900 }}>
      <h1>Disputes</h1>
      <p className="section-intro">
        If something went wrong with a rental, open a dispute. Both of you and our support team can
        talk about it here and add photos. You can open one while a rental is under way and for 14
        days after the car is returned.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <h2>Report a problem</h2>
      {!eligible.ok ? (
        <div className="alert">{eligible.error.message}</div>
      ) : eligible.data.items.length === 0 ? (
        <div className="empty">
          <p>You have no rentals you can open a dispute on right now.</p>
        </div>
      ) : (
        <div className="row-list">
          {eligible.data.items.map((booking) => (
            <div className="row-card" key={booking.bookingId}>
              <div>
                <strong>
                  {booking.carMake} {booking.carModel}
                </strong>
                <p>
                  {formatDate(booking.startDate)} to {formatDate(booking.endDate)} &middot; you were the{' '}
                  {booking.myRole} &middot; {BOOKING_STATUS[booking.status as BookingStatus]?.label ?? booking.status}
                </p>
              </div>
              <Link href={`/disputes/new?booking=${booking.bookingId}`} className="btn btn-ghost btn-small">
                Report a problem
              </Link>
            </div>
          ))}
        </div>
      )}

      <h2 style={{ marginTop: 32 }}>Your disputes</h2>
      {!mine.ok ? (
        <div className="alert">{mine.error.message}</div>
      ) : mine.data.items.length === 0 ? (
        <div className="empty">
          <p>You have not been part of any dispute.</p>
        </div>
      ) : (
        <div className="row-list">
          {mine.data.items.map((dispute) => {
            const status = DISPUTE_STATUS[dispute.status] ?? { label: dispute.status, badge: 'badge' };
            return (
              <Link key={dispute.id} href={`/disputes/${dispute.id}`} className="row-card">
                <div>
                  <strong>
                    {dispute.carMake} {dispute.carModel}
                  </strong>
                  <p>
                    {DISPUTE_CATEGORY_LABELS[dispute.category] ?? dispute.category} &middot; with{' '}
                    {dispute.otherPartyName} &middot; {dispute.messageCount}{' '}
                    {dispute.messageCount === 1 ? 'message' : 'messages'}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={status.badge}>{status.label}</span>
                  <p>{formatDateTime(dispute.createdAt)}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/disputes/page.tsx
// END OF FILE