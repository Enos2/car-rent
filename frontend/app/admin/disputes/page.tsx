// Project: Via Nostra
// File: frontend/app/admin/disputes/page.tsx
// Purpose: The support team's dispute queue: open disputes first, with tabs for the
//          resolved and withdrawn ones.

import type { Metadata } from 'next';
import Link from 'next/link';
import Pager from '@/components/Pager';
import StatusTabs from '@/components/StatusTabs';
import { apiRequest } from '@/lib/api';
import { DISPUTE_CATEGORY_LABELS, DISPUTE_STATUS } from '@/lib/engage';
import type { StaffDisputeItem } from '@/lib/engage';
import { firstParam, formatDate, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { PAGE_SIZE, offsetFor, pageFrom } from '@/lib/paging';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Disputes' };

const TABS = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

export default async function AdminDisputesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireStaff('support.handle');
  const query = await searchParams;
  const status = firstParam(query.status) || 'open';
  const page = pageFrom(firstParam(query.page));

  const result = await apiRequest<{ items: StaffDisputeItem[]; total: number }>(
    `/admin/disputes?status=${encodeURIComponent(status)}&limit=${PAGE_SIZE}&offset=${offsetFor(page)}`,
    { token },
  );

  return (
    <div>
      <StatusTabs tabs={TABS} current={status} basePath="/admin/disputes" />
      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No disputes in this list.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Opened</th>
                <th>Car</th>
                <th>Renter</th>
                <th>Owner</th>
                <th>Problem</th>
                <th>Status</th>
                <th className="num">Messages</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((dispute) => {
                const label = DISPUTE_STATUS[dispute.status] ?? { label: dispute.status, badge: 'badge' };
                return (
                  <tr key={dispute.id}>
                    <td>{formatDateTime(dispute.createdAt)}</td>
                    <td>
                      {dispute.carMake} {dispute.carModel}
                      <p className="hint">
                        {formatDate(dispute.startDate)} to {formatDate(dispute.endDate)}
                      </p>
                    </td>
                    <td>{dispute.renterName}</td>
                    <td>{dispute.ownerName}</td>
                    <td>
                      {DISPUTE_CATEGORY_LABELS[dispute.category] ?? dispute.category}
                      <p className="hint">Opened by the {dispute.openedByRole}</p>
                    </td>
                    <td>
                      <span className={label.badge}>{label.label}</span>
                    </td>
                    <td className="num">{dispute.messageCount}</td>
                    <td className="num">
                      <Link href={`/admin/disputes/${dispute.id}`} className="btn btn-ghost btn-small">
                        Open
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {result.ok ? (
        <Pager
          basePath="/admin/disputes"
          params={{ status }}
          page={page}
          pageSize={PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/disputes/page.tsx
// END OF FILE