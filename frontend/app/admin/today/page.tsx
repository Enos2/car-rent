// Project: Via Nostra
// File: frontend/app/admin/today/page.tsx
// Purpose: The hub today board: for each hub the person works at, the cars to hand over
//          today and tomorrow, late pick-ups, returns due, overdue cars and cars waiting
//          for their inspection, each linking to the page where staff do the work.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { requireStaff } from '@/lib/session';
import type { TodayBooking, TodayResponse } from '@/lib/staff-ops';

export const metadata: Metadata = { title: 'Today' };

function BookingList({
  title,
  items,
  tone,
  returns,
}: {
  title: string;
  items: TodayBooking[];
  tone?: 'bad';
  returns?: boolean;
}) {
  return (
    <div className="card board-section">
      <h3>
        {title} <span className={tone === 'bad' && items.length > 0 ? 'badge badge-bad' : 'badge'}>{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="hint">Nothing.</p>
      ) : (
        <ul className="board-list">
          {items.map((booking) => (
            <li key={booking.id}>
              <p>
                <Link href={`/admin/bookings/${booking.id}`}>
                  <strong>{booking.car}</strong> ({booking.plateNumber})
                </Link>
              </p>
              <p className="hint">
                {booking.renterName}
                {booking.renterPhone ? (
                  <>
                    {' '}
                    &middot; <a href={`tel:${booking.renterPhone}`}>{booking.renterPhone}</a>
                  </>
                ) : null}
                {' '}
                &middot; {returns ? `due back ${formatDate(booking.endDate)}` : `from ${formatDate(booking.startDate)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function TodayPage() {
  const { token, user } = await requireStaff('bookings.read');
  const result = await apiRequest<TodayResponse>('/admin/today', { token });
  const canOpenCars = user.permissions.includes('cars.review');

  if (!result.ok) {
    return <div className="alert">{result.error.message}</div>;
  }

  return (
    <div className="stack">
      <p className="section-intro">
        Today is {formatDate(result.data.today)}. You see only the hubs you are assigned to
        {user.roles.includes('super_admin') ? ' (as a super admin, every hub)' : ''}.
      </p>

      {result.data.hubs.length === 0 ? (
        <div className="empty">
          <p>You are not assigned to any hub yet. A super admin can add you under Hubs.</p>
        </div>
      ) : null}

      {result.data.hubs.map((hub) => (
        <section key={hub.id} className="stack">
          <h2>
            {hub.name} <span className="hint">{hub.city}</span>
          </h2>
          <div className="board-cols">
            <BookingList title="Late pick-ups" items={hub.pickups.late} tone="bad" />
            <BookingList title="Hand over today" items={hub.pickups.today} />
            <BookingList title="Hand over tomorrow" items={hub.pickups.tomorrow} />
          </div>
          <div className="board-cols">
            <BookingList title="Overdue returns" items={hub.returns.overdue} tone="bad" returns />
            <BookingList title="Returns due today" items={hub.returns.today} returns />
            <BookingList title="Returns due tomorrow" items={hub.returns.tomorrow} returns />
          </div>
          <div className="card board-section">
            <h3>
              Cars waiting for inspection <span className="badge">{hub.inspections.length}</span>
            </h3>
            {hub.inspections.length === 0 ? (
              <p className="hint">Nothing.</p>
            ) : (
              <ul className="board-list">
                {hub.inspections.map((car) => (
                  <li key={car.id}>
                    <p>
                      {canOpenCars ? (
                        <Link href={`/admin/cars/${car.id}`}>
                          <strong>{car.car}</strong> ({car.plateNumber})
                        </Link>
                      ) : (
                        <strong>
                          {car.car} ({car.plateNumber})
                        </strong>
                      )}
                    </p>
                    <p className="hint">Owner: {car.ownerName}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

// File: frontend/app/admin/today/page.tsx
// END OF FILE