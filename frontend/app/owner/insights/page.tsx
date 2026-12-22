// Project: Via Nostra
// File: frontend/app/owner/insights/page.tsx
// Purpose: The owner's insights page: what they earned and how many rentals they had in each
//          of the last months (as a simple chart), the totals, for each car its rentals, its
//          earnings and how busy it was over the last 90 days, and a download of their earnings
//          for a year as a CSV file for their accountant. Earnings are what the owner received,
//          after Via Nostra's commission, counted when the renter confirmed receiving the car.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { CAR_STATUS, firstParam, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { CarStatus } from '@/lib/types';

export const metadata: Metadata = { title: 'Owner insights' };

type Insights = {
  currency: string;
  currencies: string[];
  windowDays: number;
  months: Array<{ month: string; earnedMinor: number; bookings: number }>;
  totals: { earnedMinor: number; bookings: number };
  cars: Array<{
    id: string;
    make: string;
    model: string;
    plate: string;
    status: string;
    bookings: number;
    earnedMinor: number;
    rentedDays: number;
    occupancyPercent: number;
  }>;
};

const RANGES = [3, 6, 12];

function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireUser();
  const query = await searchParams;

  if (!user.roles.includes('owner')) {
    return (
      <div className="container page">
        <div className="alert">Only owner accounts have insights.</div>
      </div>
    );
  }

  const asked = Number(firstParam(query.months));
  const months = RANGES.includes(asked) ? asked : 6;
  const currency = firstParam(query.currency);
  const result = await apiRequest<Insights>(
    `/owner/insights?months=${months}${/^[A-Za-z]{3}$/.test(currency) ? `&currency=${currency}` : ''}`,
    { token },
  );

  if (!result.ok) {
    return (
      <div className="container page">
        <div className="alert">{result.error.message}</div>
      </div>
    );
  }
  const data = result.data;
  const maxEarned = Math.max(1, ...data.months.map((row) => row.earnedMinor));
  const thisYear = new Date().getFullYear();

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Insights</h1>
      </div>
      <div className="subnav">
        <Link href="/owner">Cars</Link>
        <Link href="/owner/bookings">Bookings</Link>
        <Link href="/owner/payouts">Payouts</Link>
        <Link href="/owner/promotions">Promotions</Link>
        <Link href="/owner/insights" className="active">
          Insights
        </Link>
      </div>

      <div className="subnav">
        {RANGES.map((range) => (
          <Link
            key={range}
            href={`/owner/insights?months=${range}&currency=${data.currency}`}
            className={range === months ? 'active' : undefined}
          >
            Last {range} months
          </Link>
        ))}
        {data.currencies.length > 1
          ? data.currencies.map((code) => (
              <Link
                key={code}
                href={`/owner/insights?months=${months}&currency=${code}`}
                className={code === data.currency ? 'active' : undefined}
              >
                {code}
              </Link>
            ))
          : null}
      </div>

      <div className="stats">
        <div className="stat">
          <div className="value">{formatMoney(data.totals.earnedMinor, data.currency)}</div>
          <div className="label">You earned in the last {months} months</div>
        </div>
        <div className="stat">
          <div className="value">{data.totals.bookings}</div>
          <div className="label">Paid rentals</div>
        </div>
        <div className="stat">
          <div className="value">
            {data.totals.bookings > 0 ? formatMoney(Math.round(data.totals.earnedMinor / data.totals.bookings), data.currency) : '0.00'}
          </div>
          <div className="label">Average per rental</div>
        </div>
      </div>

      <h2>Earnings by month</h2>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 180, padding: '8px 0' }} role="img" aria-label="Earnings by month">
        {data.months.map((row) => (
          <div key={row.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', height: '100%' }}>
            <span className="hint" style={{ fontSize: '0.75rem' }}>
              {row.earnedMinor > 0 ? formatMoney(row.earnedMinor, data.currency) : ''}
            </span>
            <div
              title={`${monthLabel(row.month)}: ${formatMoney(row.earnedMinor, data.currency)}, ${row.bookings} rentals`}
              style={{
                width: '100%',
                maxWidth: 56,
                height: `${Math.max(2, (row.earnedMinor / maxEarned) * 75)}%`,
                background: 'var(--primary, #1f6feb)',
                borderRadius: '4px 4px 0 0',
              }}
            />
            <span className="hint" style={{ fontSize: '0.75rem' }}>
              {monthLabel(row.month)}
            </span>
            <span className="hint" style={{ fontSize: '0.7rem' }}>
              {row.bookings} {row.bookings === 1 ? 'rental' : 'rentals'}
            </span>
          </div>
        ))}
      </div>

      <h2>Your cars</h2>
      {data.cars.length === 0 ? (
        <div className="empty">
          <p>You have no cars yet.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Car</th>
                <th>Status</th>
                <th className="num">Rentals</th>
                <th className="num">Earned</th>
                <th className="num">Busy, last {data.windowDays} days</th>
              </tr>
            </thead>
            <tbody>
              {data.cars.map((car) => {
                const status = CAR_STATUS[car.status as CarStatus];
                return (
                  <tr key={car.id}>
                    <td>
                      {car.make} {car.model}
                      <p className="hint">{car.plate}</p>
                    </td>
                    <td>
                      <span className={status?.badge ?? 'badge'}>{status?.label ?? car.status}</span>
                    </td>
                    <td className="num">{car.bookings}</td>
                    <td className="num">{formatMoney(car.earnedMinor, data.currency)}</td>
                    <td className="num">
                      {car.occupancyPercent}%
                      <p className="hint">
                        {car.rentedDays} of {data.windowDays} days
                      </p>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        Earnings are your share after Via Nostra&apos;s commission, counted when the renter confirmed they
        received the car. A car with few busy days may need a lower price, better photos or fewer blocked
        dates.
      </p>

      <div className="form-panel">
        <h2>Download earnings for your accountant</h2>
        <p className="hint">
          A spreadsheet (CSV) with one line for every booking that paid you in the year: the date, the booking, the car, and what
          you earned (rental income, late-return fees, damage payments and cancellation compensation). Open it in Excel or Google
          Sheets. Payouts are not in it, so the same money is never counted twice.
        </p>
        <div className="actions">
          <a href={`/owner/earnings?year=${thisYear}`} className="btn btn-primary">
            Earnings {thisYear} (CSV)
          </a>
          <a href={`/owner/earnings?year=${thisYear - 1}`} className="btn btn-ghost">
            Earnings {thisYear - 1} (CSV)
          </a>
        </div>
      </div>
    </div>
  );
}

// File: frontend/app/owner/insights/page.tsx
// END OF FILE