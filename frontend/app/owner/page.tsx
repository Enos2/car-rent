// Project: Via Nostra
// File: frontend/app/owner/page.tsx
// Purpose: The owner dashboard: a getting-started checklist (until the owner's first car is live,
//          with the next step as a button), balance, live cars and latest bookings at a glance,
//          ways into the insights and the price guide, and the list of the owner's cars with
//          their status, a link to manage each one, to set its pricing and (for cars that can be
//          booked) links to its calendar for blocking dates and to its insurance page.

import type { Metadata } from 'next';
import Link from 'next/link';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import {
  CAR_STATUS,
  BOOKING_STATUS,
  firstParam,
  formatDate,
  formatMoney,
} from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { OwnerBalance, OwnerBookingListResponse, OwnerCarItem } from '@/lib/types';

export const metadata: Metadata = { title: 'Owner dashboard' };

type Checklist = {
  steps: Array<{ key: string; title: string; done: boolean; waiting: boolean; detail: string; link: string }>;
  doneCount: number;
  total: number;
  next: string | null;
  complete: boolean;
};

export default async function OwnerPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireUser();
  const query = await searchParams;

  if (!user.roles.includes('owner')) {
    return (
      <div className="container page">
        <div className="empty">
          <p>Only owner accounts can list cars. Create an account as an owner to get started.</p>
          <Link href="/register" className="btn btn-primary">
            Sign up as an owner
          </Link>
        </div>
      </div>
    );
  }

  const [cars, balance, bookings, checklistResult] = await Promise.all([
    apiRequest<{ items: OwnerCarItem[] }>('/cars/mine', { token }),
    apiRequest<{ balances: OwnerBalance[] }>('/payouts/balance', { token }),
    apiRequest<OwnerBookingListResponse>('/bookings/owner?limit=5', { token }),
    apiRequest<Checklist>('/owner/checklist', { token }),
  ]);

  const carList = cars.ok ? cars.data.items : [];
  const liveCount = carList.filter((car) => car.status === 'live').length;
  const balances = balance.ok ? balance.data.balances : [];
  const recent = bookings.ok ? bookings.data.items : [];
  const checklist = checklistResult.ok && !checklistResult.data.complete ? checklistResult.data : null;
  const nextStep = checklist?.steps.find((step) => step.key === checklist.next) ?? null;

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Owner dashboard</h1>
        <Link href="/owner/cars/new" className="btn btn-primary">
          Add a car
        </Link>
      </div>

      <div className="subnav">
        <Link href="/owner" className="active">
          Cars
        </Link>
        <Link href="/owner/bookings">Bookings</Link>
        <Link href="/owner/payouts">Payouts</Link>
        <Link href="/owner/promotions">Promotions</Link>
        <Link href="/owner/insights">Insights</Link>
        <Link href="/owner/price-guide">Price guide</Link>
      </div>

      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {checklist ? (
        <div className="form-panel" style={{ marginBottom: 20 }}>
          <div className="section-head">
            <h2 style={{ margin: 0 }}>Get your car live</h2>
            <span className="hint">
              {checklist.doneCount} of {checklist.total} done
            </span>
          </div>
          <div style={{ height: 8, background: 'var(--border)', borderRadius: 4, overflow: 'hidden', margin: '8px 0 12px' }} aria-hidden="true">
            <div style={{ width: `${Math.round((checklist.doneCount / checklist.total) * 100)}%`, height: 8, background: 'var(--primary, #1f6feb)' }} />
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {checklist.steps.map((step) => {
              const isNext = step.key === checklist.next;
              return (
                <li key={step.key} style={{ display: 'flex', gap: 10, padding: '6px 0', opacity: step.done ? 0.65 : 1 }}>
                  <span aria-hidden="true" style={{ width: 22 }}>
                    {step.done ? '✓' : step.waiting ? '⏳' : isNext ? '➜' : '○'}
                  </span>
                  <span>
                    <strong>{step.title}</strong>
                    {isNext || (!step.done && step.waiting) ? <p className="hint" style={{ margin: 0 }}>{step.detail}</p> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          {nextStep ? (
            nextStep.waiting ? (
              <p className="hint" style={{ marginTop: 12 }}>
                There is nothing for you to do right now: we will tell you as soon as this step is done.
              </p>
            ) : (
              <p style={{ marginTop: 12 }}>
                <Link href={nextStep.link} className="btn btn-primary">
                  {nextStep.title}
                </Link>
              </p>
            )
          ) : null}
        </div>
      ) : null}

      {user.verificationStatus !== 'verified' && !checklist ? (
        <div className="callout">
          You must be verified before you can list a car. <Link href="/verify">Verify your identity</Link>
        </div>
      ) : null}

      {liveCount > 0 ? (
        <div className="callout">
          Want more bookings? <Link href="/owner/promotions">Promote a live car in the home feed</Link>, check{' '}
          <Link href="/owner/price-guide">what similar cars charge</Link>, offer a <strong>long-rental discount</strong>{' '}
          from a car&apos;s Pricing button, or see how your cars are doing in <Link href="/owner/insights">Insights</Link>.
        </div>
      ) : null}

      <div className="stats">
        <div className="stat">
          <div className="value">{liveCount}</div>
          <div className="label">Live cars</div>
        </div>
        <Link href="/owner/bookings" className="stat">
          <div className="value">{bookings.ok ? bookings.data.total : 0}</div>
          <div className="label">Bookings</div>
        </Link>
        <Link href="/owner/payouts" className="stat">
          <div className="value">
            {balances.length > 0
              ? balances.map((entry) => formatMoney(entry.availableMinor, entry.currency)).join(' / ')
              : '0.00'}
          </div>
          <div className="label">Available to withdraw</div>
        </Link>
      </div>

      <h2>Your cars</h2>
      {carList.length === 0 ? (
        <div className="empty">
          <p>You have not added a car yet.</p>
          <Link href="/owner/cars/new" className="btn btn-primary">
            Add your first car
          </Link>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th />
                <th>Car</th>
                <th>Plate</th>
                <th>Status</th>
                <th className="num">Per day</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {carList.map((car) => (
                <tr key={car.id}>
                  <td>
                    {car.coverPhotoId ? (
                      <img className="thumb" src={`/photos/${car.id}/${car.coverPhotoId}`} alt="" />
                    ) : (
                      <span className="thumb" />
                    )}
                  </td>
                  <td>
                    {car.year} {car.make} {car.model}
                  </td>
                  <td>{car.plateNumber}</td>
                  <td>
                    <span className={CAR_STATUS[car.status].badge}>{CAR_STATUS[car.status].label}</span>
                  </td>
                  <td className="num">{formatMoney(car.dailyPriceMinor, car.currency)}</td>
                  <td className="num">
                    <Link href={`/owner/cars/${car.id}`} className="btn btn-ghost btn-small">
                      Manage
                    </Link>{' '}
                    <Link href={`/owner/cars/${car.id}/pricing`} className="btn btn-ghost btn-small">
                      Pricing
                    </Link>{' '}
                    {car.status === 'live' || car.status === 'paused' ? (
                      <>
                        <Link href={`/owner/cars/${car.id}/calendar`} className="btn btn-ghost btn-small">
                          Calendar
                        </Link>{' '}
                        <Link href={`/owner/cars/${car.id}/insurance`} className="btn btn-ghost btn-small">
                          Insurance
                        </Link>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {recent.length > 0 ? (
        <>
          <div className="section-head">
            <h2>Latest bookings</h2>
            <Link href="/owner/bookings" className="btn btn-ghost btn-small">
              See all
            </Link>
          </div>
          <div className="row-list">
            {recent.map((booking) => (
              <div className="row-card" key={booking.id}>
                <div>
                  <strong>
                    {booking.carMake} {booking.carModel}
                  </strong>
                  <p>
                    {booking.renterFirstName} &middot; {formatDate(booking.startDate)} to{' '}
                    {formatDate(booking.endDate)}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={BOOKING_STATUS[booking.status].badge}>
                    {BOOKING_STATUS[booking.status].label}
                  </span>
                  <p>Your share {formatMoney(booking.ownerShareMinor, booking.currency)}</p>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

// File: frontend/app/owner/page.tsx
// END OF FILE