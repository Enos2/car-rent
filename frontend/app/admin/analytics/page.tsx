// Project: Via Nostra
// File: frontend/app/admin/analytics/page.tsx
// Purpose: The staff analytics page: bookings, new users, cars and the busiest hubs over
//          7, 30, 90 or 365 days, with a chart of bookings per day. Finance staff also
//          see the money and can download CSV exports for an accountant, including a
//          list of every payment and refund with its M-Pesa code.

import type { Metadata } from 'next';
import Link from 'next/link';
import Field from '@/components/Field';
import { apiRequest } from '@/lib/api';
import { CAR_STATUS, firstParam, formatDate, formatMoney, todayIso } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireStaff } from '@/lib/session';
import type { AnalyticsResponse } from '@/lib/staff-ops';
import type { CarStatus } from '@/lib/types';

export const metadata: Metadata = { title: 'Analytics' };

const RANGES = [7, 30, 90, 365];

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireStaff('bookings.read');
  const query = await searchParams;
  const asked = Number(firstParam(query.days));
  const days = RANGES.includes(asked) ? asked : 30;

  const result = await apiRequest<AnalyticsResponse>(`/admin/analytics?days=${days}`, { token });
  if (!result.ok) {
    return <div className="alert">{result.error.message}</div>;
  }
  const data = result.data;
  const max = Math.max(1, ...data.byDay.map((point) => point.count));
  const canExport = user.permissions.includes('finance.read');
  const to = todayIso();
  const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="stack">
      <div className="subnav">
        {RANGES.map((range) => (
          <Link
            key={range}
            href={`/admin/analytics?days=${range}`}
            className={range === days ? 'active' : undefined}
          >
            {range === 365 ? 'Last year' : `Last ${range} days`}
          </Link>
        ))}
      </div>

      <div className="stats">
        <div className="stat">
          <div className="value">{data.bookings.created}</div>
          <div className="label">Bookings made</div>
        </div>
        <div className="stat">
          <div className="value">{data.bookings.paid}</div>
          <div className="label">Paid</div>
        </div>
        <div className="stat">
          <div className="value">{data.bookings.completed}</div>
          <div className="label">Completed</div>
        </div>
        <div className="stat">
          <div className="value">{data.bookings.cancelled + data.bookings.expired}</div>
          <div className="label">Cancelled or expired</div>
        </div>
        <div className="stat">
          <div className="value">{data.users.newUsers}</div>
          <div className="label">
            New people ({data.users.verified} of {data.users.total} verified overall)
          </div>
        </div>
      </div>

      <h2>Bookings made per day</h2>
      <div className="bars" role="img" aria-label="Bookings made per day">
        {data.byDay.map((point) => (
          <div
            key={point.day}
            className="bar"
            title={`${formatDate(point.day)}: ${point.count}`}
            style={{ height: `${Math.max(2, (point.count / max) * 100)}%` }}
          />
        ))}
      </div>

      <div className="split">
        <div>
          <h2>Busiest hubs</h2>
          {data.topHubs.length === 0 ? (
            <div className="empty">
              <p>No hubs yet.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Hub</th>
                    <th className="num">Bookings</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topHubs.map((hub) => (
                    <tr key={hub.id}>
                      <td>
                        {hub.name}
                        <p className="hint">{hub.city}</p>
                      </td>
                      <td className="num">{hub.bookings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <h2>Cars right now</h2>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Status</th>
                  <th className="num">Cars</th>
                </tr>
              </thead>
              <tbody>
                {data.carsByStatus.map((row) => {
                  const label = CAR_STATUS[row.status as CarStatus];
                  return (
                    <tr key={row.status}>
                      <td>
                        <span className={label?.badge ?? 'badge'}>{label?.label ?? row.status}</span>
                      </td>
                      <td className="num">{row.count}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {data.money ? (
        <>
          <h2>Money in this period</h2>
          {data.money.length === 0 ? (
            <div className="empty">
              <p>No payments in this period.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th className="num">Rentals booked</th>
                    <th className="num">Commission earned</th>
                    <th className="num">Refunded</th>
                    <th className="num">Paid out to owners</th>
                  </tr>
                </thead>
                <tbody>
                  {data.money.map((row) => (
                    <tr key={row.currency}>
                      <td>{row.currency}</td>
                      <td className="num">
                        {formatMoney(row.bookedMinor, row.currency)} ({row.bookings})
                      </td>
                      <td className="num">{formatMoney(row.commissionMinor, row.currency)}</td>
                      <td className="num">{formatMoney(row.refundedMinor, row.currency)}</td>
                      <td className="num">{formatMoney(row.paidOutMinor, row.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="hint">
            Commission is counted when the renter confirms they received the car, or when a late
            cancellation keeps part of a rental.
          </p>
        </>
      ) : null}

      {canExport ? (
        <div className="form-panel">
          <h2>Download for your accountant</h2>
          <p className="hint">
            CSV files open in Excel and Google Sheets. They contain no names, emails, phone numbers or
            bank details. &quot;Payments and refunds&quot; lists every M-Pesa code. Every download is
            recorded in the audit log.
          </p>
          <form className="admin-filters" method="get" action="/admin/export">
            <Field
              label="What to export"
              name="kind"
              defaultValue="payments"
              options={[
                { value: 'payments', label: 'Payments and refunds (with M-Pesa codes)' },
                { value: 'ledger', label: 'Ledger (every movement of money)' },
                { value: 'payouts', label: 'Owner payouts' },
                { value: 'bookings', label: 'Bookings' },
              ]}
            />
            <Field label="From" name="from" type="date" defaultValue={from} required />
            <Field label="To" name="to" type="date" defaultValue={to} required />
            <button type="submit" className="btn btn-primary">
              Download CSV
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/analytics/page.tsx
// END OF FILE