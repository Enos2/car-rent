// Project: Via Nostra
// File: frontend/app/owner/cars/[id]/insurance/page.tsx
// Purpose: An owner's insurance page for one car: when the insurance ends and how many days
//          are left, whether a renewal is waiting to be checked or was refused (and why),
//          and a form to upload the renewed policy. A car whose insurance ended is paused
//          and goes live again once the renewal is approved.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { renewInsuranceAction } from '@/app/owner/insurance-actions';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, formatDateTime, todayIso } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Car insurance' };

type InsuranceInfo = {
  car: { status: string; pausedForInsurance: boolean };
  insurance: { expiresOn: string; daysLeft: number; expired: boolean } | null;
  pending: { id: string; expiresOn: string; createdAt: string } | null;
  lastRejected: { reason: string | null; reviewedAt: string | null } | null;
};

export default async function CarInsurancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token } = await requireUser();
  const encoded = encodeURIComponent(id);

  const [car, info] = await Promise.all([
    apiRequest<{ car: { make: string; model: string; year: number; plateNumber: string } }>(`/cars/mine/${encoded}`, { token }),
    apiRequest<InsuranceInfo>(`/cars/${encoded}/insurance`, { token }),
  ]);
  if (!car.ok || !info.ok) {
    const failed = !car.ok ? car : info;
    if (!failed.ok && failed.status === 0) {
      return (
        <div className="container page">
          <div className="alert">{failed.error.message}</div>
        </div>
      );
    }
    notFound();
  }

  const { insurance, pending, lastRejected } = info.data;
  const canRenew = info.data.car.status === 'live' || info.data.car.status === 'paused';
  const tomorrow = new Date(new Date(`${todayIso()}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href="/owner">&larr; Your cars</Link>
      </p>
      <h1>
        Insurance: {car.data.car.year} {car.data.car.make} {car.data.car.model}
      </h1>
      <p className="section-intro">
        A car can only be rented while its insurance is valid. We warn you 30, 14, 7, 3 and 1 days before
        it ends, and on the day it ends the car is paused automatically. Upload the renewed policy and a
        hub manager checks it, usually within one working day, so please do not wait for the last day.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {info.data.car.pausedForInsurance ? (
        <div className="alert">
          This car is <strong>paused because its insurance ended</strong>. It cannot be booked until a
          renewed policy is approved.
        </div>
      ) : null}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3>Current insurance</h3>
        {insurance ? (
          <p>
            Valid until <strong>{formatDate(insurance.expiresOn)}</strong>
            {insurance.expired ? (
              <span className="badge badge-bad"> Ended</span>
            ) : insurance.daysLeft <= 30 ? (
              <span className="badge badge-warn">
                {' '}
                {insurance.daysLeft} {insurance.daysLeft === 1 ? 'day' : 'days'} left
              </span>
            ) : (
              <span className="badge badge-ok"> {insurance.daysLeft} days left</span>
            )}
          </p>
        ) : (
          <p className="hint">No insurance is on file for this car.</p>
        )}
      </div>

      {pending ? (
        <div className="callout">
          <strong>A renewal is waiting to be checked.</strong> You sent a policy ending{' '}
          {formatDate(pending.expiresOn)} on {formatDateTime(pending.createdAt)}. You will be told when it
          has been checked.
        </div>
      ) : null}

      {!pending && lastRejected ? (
        <div className="alert">
          <strong>Your last renewal was not accepted:</strong> {lastRejected.reason}. Please upload the
          policy again.
        </div>
      ) : null}

      {canRenew && !pending ? (
        <form action={renewInsuranceAction} className="form-panel">
          <h2>Upload the renewed policy</h2>
          <input type="hidden" name="carId" value={id} />
          <div className="field">
            <label htmlFor="file">Insurance certificate (PDF or photo)</label>
            <input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" required />
          </div>
          <Field
            label="The new policy ends on"
            name="expiresOn"
            type="date"
            min={tomorrow}
            required
            hint={insurance && !insurance.expired ? `It must end after the current policy (${formatDate(insurance.expiresOn)}).` : undefined}
          />
          <button type="submit" className="btn btn-primary">
            Send for checking
          </button>
        </form>
      ) : null}
    </div>
  );
}

// File: frontend/app/owner/cars/[id]/insurance/page.tsx
// END OF FILE