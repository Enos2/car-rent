// Project: Via Nostra
// File: frontend/app/admin/stuck/page.tsx
// Purpose: The staff "Stuck work" page: everything that has been waiting too long right now, in
//          one place: cars waiting for review, approved cars the owner has not brought to the
//          hub, payments that need checking, and cars that are days overdue, each with how long
//          it has waited and a link to deal with it. Every staff member sees only the sections
//          their rank allows.

import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { requireStaff } from '@/lib/session';

type Stuck = {
  carsWaitingReview: Array<{ id: string; make: string; model: string; plate: string; hubName: string | null; hours: number }> | null;
  carsAwaitingDropoff: Array<{ id: string; make: string; model: string; plate: string; hubName: string | null; days: number }> | null;
  paymentsToReview: Array<{ attemptId: string; bookingId: string; make: string; model: string; amountMinor: number; currency: string; hours: number }> | null;
  overdueReturns: Array<{ id: string; make: string; model: string; plate: string; hubName: string; renterName: string; lateDays: number }> | null;
};

function Section({ title, hint, empty, children }: { title: string; hint: string; empty: boolean; children: React.ReactNode }) {
  return (
    <div className="form-panel">
      <h3>{title}</h3>
      <p className="hint">{hint}</p>
      {empty ? <p className="hint">Nothing is stuck here. Well done.</p> : children}
    </div>
  );
}

export default async function StuckWorkPage() {
  const { token } = await requireStaff();
  const result = await apiRequest<Stuck>('/admin/stuck', { token });
  if (!result.ok) {
    return <div className="alert">{result.error.message}</div>;
  }
  const { carsWaitingReview, carsAwaitingDropoff, paymentsToReview, overdueReturns } = result.data;
  const nothingToSee = !carsWaitingReview && !carsAwaitingDropoff && !paymentsToReview && !overdueReturns;

  return (
    <div className="stack">
      <h2>Stuck work</h2>
      <p className="hint">
        Things that have waited too long. You also get a notification when something first becomes stuck, and again if it
        stays stuck.
      </p>
      {nothingToSee ? <p className="hint">Your rank has no work queues to watch.</p> : null}

      {carsWaitingReview ? (
        <Section title="Cars waiting for review (over a day)" hint="The owner has sent the documents and is waiting." empty={carsWaitingReview.length === 0}>
          <div className="row-list">
            {carsWaitingReview.map((car) => (
              <div className="row-card" key={car.id}>
                <div>
                  <strong>
                    {car.make} {car.model}
                  </strong>
                  <p className="hint">
                    {car.plate} &middot; {car.hubName ?? 'No hub'} &middot; waiting {car.hours} hours
                  </p>
                </div>
                <Link href={`/admin/cars/${car.id}`} className="btn btn-ghost btn-small">
                  Review
                </Link>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {carsAwaitingDropoff ? (
        <Section title="Approved cars not brought to the hub (over 3 days)" hint="The owner has been told. After 10 days the hub is told too." empty={carsAwaitingDropoff.length === 0}>
          <div className="row-list">
            {carsAwaitingDropoff.map((car) => (
              <div className="row-card" key={car.id}>
                <div>
                  <strong>
                    {car.make} {car.model}
                  </strong>
                  <p className="hint">
                    {car.plate} &middot; for {car.hubName ?? 'a hub'} &middot; approved {car.days} days ago
                  </p>
                </div>
                <Link href={`/admin/cars/${car.id}`} className="btn btn-ghost btn-small">
                  Open
                </Link>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {paymentsToReview ? (
        <Section title="Payments that need checking (over 4 hours)" hint="The amount did not match, so someone must check it with the payment provider before anything else." empty={paymentsToReview.length === 0}>
          <div className="row-list">
            {paymentsToReview.map((item) => (
              <div className="row-card" key={item.attemptId}>
                <div>
                  <strong>
                    {item.make} {item.model}
                  </strong>
                  <p className="hint">
                    {formatMoney(item.amountMinor, item.currency)} expected &middot; waiting {item.hours} hours
                  </p>
                </div>
                <Link href={`/admin/bookings/${item.bookingId}`} className="btn btn-ghost btn-small">
                  Open
                </Link>
              </div>
            ))}
          </div>
        </Section>
      ) : null}

      {overdueReturns ? (
        <Section title="Cars 3 or more days overdue" hint="The renter still has the car. The hub, support and super admins have been told." empty={overdueReturns.length === 0}>
          <div className="row-list">
            {overdueReturns.map((item) => (
              <div className="row-card" key={item.id}>
                <div>
                  <strong>
                    {item.make} {item.model}
                  </strong>
                  <p className="hint">
                    {item.plate} &middot; {item.hubName} &middot; {item.renterName} &middot; {item.lateDays} days late
                  </p>
                </div>
                <Link href={`/admin/bookings/${item.id}`} className="btn btn-ghost btn-small">
                  Open
                </Link>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/stuck/page.tsx
// END OF FILE