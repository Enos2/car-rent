// Project: Via Nostra
// File: frontend/app/admin/disputes/[id]/page.tsx
// Purpose: One dispute for support staff: the full conversation, the evidence, and
//          the form to record the decision. Staff cannot resolve a dispute on their
//          own booking. The decision does not move money; the booking and finance
//          tools do that.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { resolveDisputeAction } from '@/app/admin/disputes/actions';
import DisputeThread from '@/components/DisputeThread';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import type { DisputeDetail } from '@/lib/engage';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireStaff } from '@/lib/session';

export default async function AdminDisputePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token, user } = await requireStaff('support.handle');

  const result = await apiRequest<DisputeDetail>(`/disputes/${encodeURIComponent(id)}`, { token });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) {
      notFound();
    }
    return <div className="alert">{result.error.message}</div>;
  }

  const data = result.data;
  const isParty = data.viewerRole !== 'staff';
  const open = data.dispute.status === 'open';
  const canSeeBooking = user.permissions.includes('bookings.read');

  return (
    <div className="stack">
      <p className="hint">
        <Link href="/admin/disputes">&larr; Disputes</Link>
        {canSeeBooking ? (
          <>
            {' '}
            &middot; <Link href={`/admin/bookings/${data.booking.id}`}>open the booking</Link>
          </>
        ) : null}
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <DisputeThread data={data} back={`/admin/disputes/${id}`} />

      {open && isParty ? (
        <div className="callout">You are part of this dispute, so another staff member must resolve it.</div>
      ) : null}

      {open && !isParty ? (
        <form action={resolveDisputeAction} className="form-panel">
          <h2>Record the decision</h2>
          <p className="hint">
            Both people will see your decision and your reasons. This does not move any money. If money
            must change hands, use the booking and finance tools.
          </p>
          <input type="hidden" name="id" value={data.dispute.id} />
          <Field
            label="Decision"
            name="outcome"
            defaultValue="no_fault"
            options={[
              { value: 'in_favour_of_opener', label: 'In favour of the person who opened the dispute' },
              { value: 'in_favour_of_other_party', label: 'In favour of the other person' },
              { value: 'no_fault', label: 'No fault found' },
            ]}
          />
          <Field
            label="Your reasons (both people will read this)"
            name="resolution"
            rows={5}
            required
            minLength={10}
            maxLength={2000}
          />
          <button type="submit" className="btn btn-ok">
            Resolve dispute
          </button>
        </form>
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/disputes/[id]/page.tsx
// END OF FILE