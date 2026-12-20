// Project: Via Nostra
// File: frontend/app/alerts/page.tsx
// Purpose: The renter's availability alerts: the cars they asked to be told about and the dates, which
//          ones are still waiting and which ones came true (with a link that opens the car with the
//          dates filled in), and a button to remove each one.

import type { Metadata } from 'next';
import Link from 'next/link';
import { removeAlertAction } from '@/app/alert-actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'My availability alerts' };

type Alert = {
  id: string;
  carId: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  notifiedAt: string | null;
};

export default async function AlertsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { token } = await requireUser();
  const query = await searchParams;
  const result = await apiRequest<{ items: Alert[] }>('/alerts', { token });

  return (
    <div className="container page" style={{ maxWidth: 760 }}>
      <h1>My availability alerts</h1>
      <p className="section-intro">
        When a car you want is taken on your dates, ask to be told if the dates free up (a cancellation, an unpaid booking
        that expired, or the owner opening the dates again). We tell you once, and the alert stays here until its dates pass.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>You have no alerts. Open a car that is booked on your dates and use &quot;Notify me if they free up&quot;.</p>
          <Link href="/cars" className="btn btn-primary">
            Find a car
          </Link>
        </div>
      ) : (
        <div className="row-list">
          {result.data.items.map((alert) => (
            <div className="row-card" key={alert.id}>
              <div>
                <strong>
                  {alert.carMake} {alert.carModel}
                </strong>
                <p>
                  {formatDate(alert.startDate)} to {formatDate(alert.endDate)}
                </p>
                {alert.notifiedAt ? (
                  <p>
                    <span className="badge badge-ok">Free now</span>{' '}
                    <Link href={`/cars/${alert.carId}?start=${alert.startDate}&end=${alert.endDate}`}>Book it</Link>
                  </p>
                ) : (
                  <p>
                    <span className="badge badge-warn">Waiting</span>
                  </p>
                )}
              </div>
              <form action={removeAlertAction}>
                <input type="hidden" name="id" value={alert.id} />
                <button type="submit" className="btn btn-ghost btn-small">
                  Remove
                </button>
              </form>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/alerts/page.tsx
// END OF FILE