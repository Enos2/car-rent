// Project: Via Nostra
// File: frontend/app/owner/cars/[id]/pricing/page.tsx
// Purpose: An owner's pricing page for one car: the long-rental discounts, a percentage off
//          for 7 days or more and a larger one for 28 days or more, with an example of what a
//          renter would pay and what the owner would earn. Only bookings made afterwards get
//          the new discounts.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { saveLongStayAction } from '@/app/owner/pricing-actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { rentalPrice } from '@/lib/pricing';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Car pricing' };

export default async function CarPricingPage({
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

  const [car, tiers] = await Promise.all([
    apiRequest<{ car: { make: string; model: string; year: number; currency: string; dailyPriceMinor: number } }>(
      `/cars/mine/${encoded}`,
      { token },
    ),
    apiRequest<{ weeklyPercent: number; monthlyPercent: number }>(`/cars/${encoded}/long-stay`),
  ]);
  if (!car.ok || !tiers.ok) {
    notFound();
  }
  const { make, model, year, currency, dailyPriceMinor } = car.data.car;
  const week = rentalPrice(dailyPriceMinor, 7, tiers.data);
  const month = rentalPrice(dailyPriceMinor, 28, tiers.data);

  return (
    <div className="container page" style={{ maxWidth: 720 }}>
      <p className="hint">
        <Link href="/owner">&larr; Your cars</Link>
      </p>
      <h1>
        Long-rental discounts: {year} {make} {model}
      </h1>
      <p className="section-intro">
        Offer renters a lower daily price for longer rentals. It fills your car for more days, and renters see the
        discount on your car&apos;s page and in search. The discount comes off your own price, so you earn a little less
        per day on long rentals. Bookings that already exist keep their price.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <form action={saveLongStayAction} className="form-panel">
        <input type="hidden" name="carId" value={id} />
        <div className="form-grid">
          <div className="field">
            <label htmlFor="weeklyPercent">Off for 7 days or more (%)</label>
            <input id="weeklyPercent" name="weeklyPercent" type="number" min={0} max={50} step={1} defaultValue={tiers.data.weeklyPercent} required />
          </div>
          <div className="field">
            <label htmlFor="monthlyPercent">Off for 28 days or more (%)</label>
            <input id="monthlyPercent" name="monthlyPercent" type="number" min={0} max={50} step={1} defaultValue={tiers.data.monthlyPercent} required />
            <p className="hint">It cannot be smaller than the discount for 7 days. The most you can offer is 50%.</p>
          </div>
        </div>
        <button type="submit" className="btn btn-primary">
          Save the discounts
        </button>
      </form>

      <h2>What it means for a rental</h2>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Rental</th>
              <th className="num">Renter pays for the rental</th>
              <th className="num">Saved by the renter</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>6 days or fewer</td>
              <td className="num">{formatMoney(dailyPriceMinor, currency)} a day</td>
              <td className="num">-</td>
            </tr>
            <tr>
              <td>7 days</td>
              <td className="num">{formatMoney(week.subtotalMinor, currency)}</td>
              <td className="num">{week.discountMinor > 0 ? formatMoney(week.discountMinor, currency) : '-'}</td>
            </tr>
            <tr>
              <td>28 days</td>
              <td className="num">{formatMoney(month.subtotalMinor, currency)}</td>
              <td className="num">{month.discountMinor > 0 ? formatMoney(month.discountMinor, currency) : '-'}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        Via Nostra&apos;s commission is taken from what the renter pays for the rental, so you earn that amount minus the
        commission.
      </p>
    </div>
  );
}

// File: frontend/app/owner/cars/[id]/pricing/page.tsx
// END OF FILE