// Project: Via Nostra
// File: frontend/app/owner/bookings/page.tsx
// Purpose: The owner's bookings: every booking of their cars with the renter's first
//          name and rating, the dates, the status and the owner's share of the money,
//          and a link to the conversation with the renter once the booking is paid.
//          After a rental is completed the owner can rate the renter here.

import type { Metadata } from 'next';
import Link from 'next/link';
import { submitOwnerReviewAction } from '@/app/owner/review-actions';
import Flash from '@/components/Flash';
import Stars from '@/components/Stars';
import { apiRequest } from '@/lib/api';
import type { OwnerBookingRow, Reputation } from '@/lib/engage';
import { BOOKING_STATUS, firstParam, formatDate, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { PendingReview } from '@/lib/trust';

export const metadata: Metadata = { title: 'Owner bookings' };

// The bookings where the renter and the owner can write to each other.
const CHAT_STATUSES: string[] = ['confirmed', 'handed_over', 'in_progress', 'completed'];

export default async function OwnerBookingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireUser();
  const query = await searchParams;
  if (!user.roles.includes('owner')) {
    return (
      <div className="container page">
        <div className="alert">Only owner accounts have owner bookings.</div>
      </div>
    );
  }

  const [result, pending] = await Promise.all([
    apiRequest<{ items: OwnerBookingRow[]; total: number }>('/bookings/owner?limit=100', { token }),
    apiRequest<{ items: PendingReview[] }>('/reviews/pending', { token }),
  ]);

  const rows = result.ok ? result.data.items : [];
  const renterIds = [...new Set(rows.map((booking) => booking.renterId))].slice(0, 20);
  const reputation =
    renterIds.length > 0
      ? await apiRequest<{ items: Reputation[] }>(`/reputation?ids=${renterIds.join(',')}`, { token })
      : null;
  const ratings = new Map(
    (reputation && reputation.ok ? reputation.data.items : []).map((entry) => [entry.userId, entry]),
  );
  const canRate = new Set(
    (pending.ok ? pending.data.items : [])
      .filter((entry) => entry.direction === 'owner_to_renter')
      .map((entry) => entry.bookingId),
  );

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Owner bookings</h1>
      </div>
      <div className="subnav">
        <Link href="/owner">Cars</Link>
        <Link href="/owner/bookings" className="active">
          Bookings
        </Link>
        <Link href="/owner/payouts">Payouts</Link>
        <Link href="/owner/promotions">Promotions</Link>
      </div>

      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : rows.length === 0 ? (
        <div className="empty">
          <p>No one has booked your cars yet.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Car</th>
                <th>Renter</th>
                <th>Dates</th>
                <th>Status</th>
                <th className="num">Rental</th>
                <th className="num">Your share</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((booking) => {
                const rating = ratings.get(booking.renterId)?.asRenter;
                return (
                  <tr key={booking.id}>
                    <td>
                      {booking.carMake} {booking.carModel}
                      <br />
                      <span className="hint">{booking.plateNumber}</span>
                    </td>
                    <td>
                      {booking.renterFirstName}
                      <p className="hint">
                        {rating && rating.average !== null ? (
                          <>
                            <Stars value={rating.average} /> {rating.average} ({rating.count})
                          </>
                        ) : (
                          'No ratings yet'
                        )}
                      </p>
                    </td>
                    <td>
                      {formatDate(booking.startDate)} to {formatDate(booking.endDate)}
                    </td>
                    <td>
                      <span className={BOOKING_STATUS[booking.status].badge}>
                        {BOOKING_STATUS[booking.status].label}
                      </span>
                      {CHAT_STATUSES.includes(booking.status) ? (
                        <p>
                          <Link href={`/bookings/${booking.id}/messages`}>Message the renter</Link>
                        </p>
                      ) : null}
                      {canRate.has(booking.id) ? (
                        <details className="cancel-box">
                          <summary>Rate the renter</summary>
                          <form action={submitOwnerReviewAction}>
                            <input type="hidden" name="bookingId" value={booking.id} />
                            <select name="rating" defaultValue="5" aria-label="Rating">
                              <option value="5">5 - Excellent</option>
                              <option value="4">4 - Good</option>
                              <option value="3">3 - Okay</option>
                              <option value="2">2 - Poor</option>
                              <option value="1">1 - Terrible</option>
                            </select>
                            <textarea name="comment" rows={2} maxLength={1000} placeholder="Comment (optional)" />
                            <button type="submit" className="btn btn-ghost btn-small">
                              Save rating
                            </button>
                          </form>
                        </details>
                      ) : null}
                    </td>
                    <td className="num">{formatMoney(booking.subtotalMinor, booking.currency)}</td>
                    <td className="num">{formatMoney(booking.ownerShareMinor, booking.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        Your share is paid out after the renter confirms they received the car, minus Via Nostra&apos;s
        commission. Problem with a rental? <Link href="/disputes">Open a dispute</Link>.
      </p>
    </div>
  );
}

// File: frontend/app/owner/bookings/page.tsx
// END OF FILE