// Project: Via Nostra
// File: frontend/app/admin/mfa-requests/page.tsx
// Purpose: Where super admins decide on two-factor reset requests from people who lost
//          their phone. Approving needs the person's email typed in, and nobody can
//          decide their own request. A reminder explains how to check who is asking.

import type { Metadata } from 'next';
import {
  approveMfaResetAction,
  rejectMfaResetAction,
} from '@/app/admin/mfa-requests/actions';
import Flash from '@/components/Flash';
import Pager from '@/components/Pager';
import StatusTabs from '@/components/StatusTabs';
import { apiRequest } from '@/lib/api';
import { ROLE_LABELS, firstParam, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { PAGE_SIZE, offsetFor, pageFrom } from '@/lib/paging';
import { requireStaff } from '@/lib/session';
import type { MfaResetItem } from '@/lib/staff-ops';

export const metadata: Metadata = { title: 'Two-factor resets' };

const TABS = [
  { value: 'pending', label: 'Waiting' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Declined' },
  { value: 'expired', label: 'Expired' },
];

export default async function MfaRequestsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireStaff('staff.manage');
  const query = await searchParams;
  const status = firstParam(query.status) || 'pending';
  const page = pageFrom(firstParam(query.page));

  const result = await apiRequest<{ items: MfaResetItem[]; total: number }>(
    `/admin/mfa-requests?status=${encodeURIComponent(status)}&limit=${PAGE_SIZE}&offset=${offsetFor(page)}`,
    { token },
  );

  return (
    <div>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <div className="callout">
        <strong>Before you approve:</strong> make sure the request really comes from that person. Call
        them on a number you already had, or speak to them in person. Anyone who knows their password
        can file a request, so never approve one you have not checked. If you are the only super admin,
        the server owner can run <code>npm run reset-mfa -- their@email.com</code> instead.
      </div>

      <StatusTabs tabs={TABS} current={status} basePath="/admin/mfa-requests" />

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No requests in this list.</p>
        </div>
      ) : (
        <div className="stack">
          {result.data.items.map((item) => {
            const isOwn = item.userId === user.id;
            return (
              <div className="form-panel" key={item.id}>
                <div className="section-head">
                  <h3 style={{ margin: 0 }}>
                    {item.fullName} <span className="hint">{item.email}</span>
                  </h3>
                  <span className="chips">
                    {item.roles.map((role) => (
                      <span className="badge" key={role}>
                        {ROLE_LABELS[role] ?? role}
                      </span>
                    ))}
                  </span>
                </div>
                <p className="hint">Asked on {formatDateTime(item.createdAt)}</p>
                {item.note ? <p className="claim">{item.note}</p> : null}
                {item.status !== 'pending' ? (
                  <p className="hint">
                    {item.status === 'approved' ? 'Approved' : item.status === 'rejected' ? 'Declined' : 'Expired'}
                    {item.decidedAt ? ` on ${formatDateTime(item.decidedAt)}` : ''}
                    {item.decisionNote ? `: ${item.decisionNote}` : ''}
                  </p>
                ) : null}

                {item.status === 'pending' && isOwn ? (
                  <div className="callout">This is your own request. Another super admin must decide it.</div>
                ) : null}

                {item.status === 'pending' && !isOwn ? (
                  <div className="split">
                    <form action={approveMfaResetAction} className="stack">
                      <input type="hidden" name="id" value={item.id} />
                      <div className="field">
                        <label htmlFor={`confirm-${item.id}`}>Type their email to confirm</label>
                        <input id={`confirm-${item.id}`} name="confirmEmail" type="email" required />
                      </div>
                      <button type="submit" className="btn btn-ok btn-small">
                        Approve and turn off their two-factor login
                      </button>
                    </form>
                    <form action={rejectMfaResetAction} className="stack">
                      <input type="hidden" name="id" value={item.id} />
                      <div className="field">
                        <label htmlFor={`reason-${item.id}`}>Reason (they will read it)</label>
                        <input id={`reason-${item.id}`} name="reason" type="text" minLength={5} maxLength={500} required />
                      </div>
                      <button type="submit" className="btn btn-danger btn-small">
                        Decline
                      </button>
                    </form>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {result.ok ? (
        <Pager
          basePath="/admin/mfa-requests"
          params={{ status }}
          page={page}
          pageSize={PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/mfa-requests/page.tsx
// END OF FILE