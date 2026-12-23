// Project: Via Nostra
// File: frontend/app/trips/page.tsx
// Purpose: A renter's trips of a year: how many trips they took, how many days, how many they
//          cancelled or still have under way, and what they spent on the finished and cancelled
//          ones (what they paid minus what was refunded), then every trip with its cost, and a
//          download of the year as a spreadsheet for an expense claim. A year can be picked.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { BOOKING_STATUS, firstParam, formatDate, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'My trips' };

type Trips = {
  year: number;
  years: number[];
  summary: {
    trips: number;
    days: number;
    cancelled: number;
    underWay: number;
    spent: Array<{ currency: string; amountMinor: number }>;
  };
  items: Array<{
    id: string;
    startDate: string;
    endDate: string;
    days: number;
    status: keyof typeof BOOKING_STATUS;
    carMake: string;
    carModel: string;
    plate: string;
    hubCity: string;
    currency: string;
    paidMinor: number;
    refundedMinor: number;
    costMinor: number;
    settled: boolean;
  }>;
};

export default async function TripsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { token } = await requireUser();
  const query = await searchParams;
  const asked = firstParam(query.year);
  const result = await apiRequest<Trips>(`/account/trips${/^\d{4}$/.test(asked) ? `?year=${asked}` : ''}`, { token });
  if (!result.ok) {
    return (
      <div className="container page">
        <div className="alert">{result.error.message}</div>
      </div>
    );
  }
  const { year, years, summary, items } = result.data;
  const choices = [...new Set([year, ...years])].sort((a, b) => b - a);

  return (
    <div className="container page">
      <p className="hint">
        <Link href="/bookings">&larr; My bookings</Link>
      </p>
      <div className="section-head">
        <h1>My trips in {year}</h1>
        <a href={`/trips/download?year=${year}`} className="btn btn-ghost">
          Download {year} (CSV)
        </a>
      </div>
      <div className="subnav">
        {choices.map((choice) => (
          <Link key={choice} href={`/trips?year=${choice}`} className={choice === year ? 'active' : undefined}>
            {choice}
          </Link>
        ))}
      </div>

      <div className="stats">
        <div className="stat">
          <div className="value">{summary.trips}</div>
          <div className="label">{summary.trips === 1 ? 'Trip' : 'Trips'}</div>
        </div>
        <div className="stat">
          <div className="value">{summary.days}</div>
          <div className="label">{summary.days === 1 ? 'Day on the road' : 'Days on the road'}</div>
        </div>
        <div className="stat">
          <div className="value">
            {summary.spent.length > 0 ? summary.spent.map((entry) => formatMoney(entry.amountMinor, entry.currency)).join(' / ') : '0.00'}
          </div>
          <div className="label">Spent on finished trips</div>
        </div>
      </div>
      {summary.cancelled > 0 || summary.underWay > 0 ? (
        <p className="hint">
          {summary.underWay > 0 ? `${summary.underWay} still booked or under way (the deposit is not counted as spent yet). ` : ''}
          {summary.cancelled > 0 ? `${summary.cancelled} cancelled.` : ''}
        </p>
      ) : null}

      {items.length === 0 ? (
        <div className="empty">
          <p>You have no trips in {year}.</p>
          <Link href="/cars" className="btn btn-primary">
            Find a car
          </Link>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Trip</th>
                <th>Status</th>
                <th className="num">Paid</th>
                <th className="num">Refunded</th>
                <th className="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              {items.map((trip) => {
                const status = BOOKING_STATUS[trip.status];
                return (
                  <tr key={trip.id}>
                    <td>
                      <Link href={`/bookings/${trip.id}`}>
                        {trip.carMake} {trip.carModel}
                      </Link>
                      <p className="hint">
                        {formatDate(trip.startDate)} to {formatDate(trip.endDate)} &middot; {trip.days} {trip.days === 1 ? 'day' : 'days'} &middot; {trip.hubCity}
                      </p>
                    </td>
                    <td>
                      <span className={status?.badge ?? 'badge'}>{status?.label ?? trip.status}</span>
                    </td>
                    <td className="num">{formatMoney(trip.paidMinor, trip.currency)}</td>
                    <td className="num">{formatMoney(trip.refundedMinor, trip.currency)}</td>
                    <td className="num">{trip.settled ? formatMoney(trip.costMinor, trip.currency) : 'Not final yet'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        The cost of a trip is what you paid minus what was refunded to you, so a late-return fee or a damage deduction kept from
        your deposit is included. For a receipt of a trip, open it and download its receipt.
      </p>
    </div>
  );
}

// File: frontend/app/trips/page.tsx
// END OF FILE