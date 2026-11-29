// Project: Via Nostra
// File: frontend/app/disputes/new/page.tsx
// Purpose: The form for opening a dispute on one rental: the person chooses what
//          kind of problem it is and describes what happened.

import type { Metadata } from 'next';
import Link from 'next/link';
import { openDisputeAction } from '@/app/disputes/actions';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { DISPUTE_CATEGORIES } from '@/lib/engage';
import type { EligibleBooking } from '@/lib/engage';
import { firstParam, formatDate } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Report a problem' };

export default async function NewDisputePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;
  const bookingId = firstParam(query.booking);

  const eligible = await apiRequest<{ items: EligibleBooking[] }>('/disputes/eligible', { token });
  const booking = eligible.ok
    ? eligible.data.items.find((entry) => entry.bookingId === bookingId)
    : undefined;

  return (
    <div className="container page" style={{ maxWidth: 760 }}>
      <p className="hint">
        <Link href="/disputes">&larr; Disputes</Link>
      </p>
      <h1>Report a problem</h1>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {!booking ? (
        <div className="empty">
          <p>
            This rental cannot have a dispute opened right now. It may already have one, or the 14
            days after the return may have passed.
          </p>
          <Link href="/disputes" className="btn btn-ghost">
            Back to disputes
          </Link>
        </div>
      ) : (
        <form action={openDisputeAction} className="form-panel">
          <p>
            <strong>
              {booking.carMake} {booking.carModel}
            </strong>
            <br />
            <span className="hint">
              {formatDate(booking.startDate)} to {formatDate(booking.endDate)}
            </span>
          </p>
          <input type="hidden" name="bookingId" value={booking.bookingId} />
          <Field
            label="What kind of problem is it?"
            name="category"
            defaultValue="car_condition"
            options={DISPUTE_CATEGORIES}
          />
          <Field
            label="What happened?"
            name="description"
            rows={6}
            required
            minLength={20}
            maxLength={2000}
            hint="Be specific and fair: what, when and what you want to happen. You can add photos after you open the dispute."
          />
          <button type="submit" className="btn btn-primary">
            Open dispute
          </button>
          <p className="hint">
            The other person and our support team will be told. Please do not agree private payments
            outside Via Nostra.
          </p>
        </form>
      )}
    </div>
  );
}

// File: frontend/app/disputes/new/page.tsx
// END OF FILE