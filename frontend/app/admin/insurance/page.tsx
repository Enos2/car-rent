// Project: Via Nostra
// File: frontend/app/admin/insurance/page.tsx
// Purpose: The staff page for insurance renewals: each renewal an owner uploaded, with the
//          car, the owner, the old and new end dates and a link to open the document
//          (every opening is audited). Staff approve it (which puts a car that was paused
//          for its insurance back live) or refuse it with a reason. Nobody can review
//          their own car.

import type { Metadata } from 'next';
import { approveRenewalAction, rejectRenewalAction } from '@/app/admin/insurance/actions';
import Flash from '@/components/Flash';
import StatusTabs from '@/components/StatusTabs';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Insurance renewals' };

const TABS = [
  { value: 'pending', label: 'Waiting' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Refused' },
];

type Renewal = {
  id: string;
  make: string;
  model: string;
  plateNumber: string;
  carStatus: string;
  pausedForInsurance: boolean;
  ownerId: string;
  ownerName: string;
  newExpiresOn: string;
  currentExpiresOn: string | null;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

export default async function InsuranceRenewalsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireStaff('cars.review');
  const query = await searchParams;
  const status = firstParam(query.status) || 'pending';

  const result = await apiRequest<{ items: Renewal[] }>(
    `/admin/insurance-renewals?status=${encodeURIComponent(status)}&limit=50`,
    { token },
  );

  return (
    <div className="stack">
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <StatusTabs tabs={TABS} current={status} basePath="/admin/insurance" />
      <div className="callout">
        Open the document and check that it is a valid policy for <strong>this car</strong> (the plate
        number matches) that really ends on the date the owner typed. Approving it updates the car&apos;s
        insurance record, and a car that was paused because its insurance ended goes live again.
      </div>

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No renewals in this list.</p>
        </div>
      ) : (
        <div className="stack">
          {result.data.items.map((renewal) => (
            <div className="form-panel" key={renewal.id}>
              <div className="section-head">
                <h3 style={{ margin: 0 }}>
                  {renewal.make} {renewal.model}{' '}
                  <span className="mono">({renewal.plateNumber})</span>
                </h3>
                {renewal.pausedForInsurance ? <span className="badge badge-bad">Paused: insurance ended</span> : null}
              </div>
              <p>
                Owner: <strong>{renewal.ownerName}</strong> &middot; sent {formatDateTime(renewal.createdAt)}
              </p>
              <p>
                Insurance on file ends{' '}
                <strong>{renewal.currentExpiresOn ? formatDate(renewal.currentExpiresOn) : 'never recorded'}</strong>.
                The new policy ends <strong>{formatDate(renewal.newExpiresOn)}</strong>.
              </p>
              <p>
                <a href={`/admin/insurance/${renewal.id}/file`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-small">
                  Open the document
                </a>
              </p>

              {renewal.status === 'rejected' && renewal.rejectionReason ? (
                <p className="hint">Refused: {renewal.rejectionReason}</p>
              ) : null}

              {renewal.status === 'pending' && renewal.ownerId !== user.id ? (
                <div className="actions">
                  <form action={approveRenewalAction}>
                    <input type="hidden" name="id" value={renewal.id} />
                    <button type="submit" className="btn btn-ok btn-small">
                      Approve
                    </button>
                  </form>
                  <form action={rejectRenewalAction} className="inline-form">
                    <input type="hidden" name="id" value={renewal.id} />
                    <input type="text" name="reason" placeholder="Why is it not accepted?" minLength={5} maxLength={500} required />
                    <button type="submit" className="btn btn-danger btn-small">
                      Refuse
                    </button>
                  </form>
                </div>
              ) : null}
              {renewal.status === 'pending' && renewal.ownerId === user.id ? (
                <p className="hint">This is your own car, so someone else must review it.</p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/admin/insurance/page.tsx
// END OF FILE