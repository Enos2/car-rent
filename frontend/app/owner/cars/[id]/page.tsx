// Project: Via Nostra
// File: frontend/app/owner/cars/[id]/pricing/page.tsx
// Purpose: An owner's pricing page for one car: the weekend price (a percentage more or less
//          for Saturdays and Sundays) and the long-rental discounts (a percentage off for 7
//          days or more and a larger one for 28 days or more), with examples of what a renter
//          would pay. Only bookings made afterwards get the new prices.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { saveLongStayAction, saveWeekendAction } from '@/app/owner/pricing-actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { rentalPrice, weekendDailyMinor } from '@/lib/pricing';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Car pricing' };

// A Monday and a Friday, so the examples have a known number of weekend days.
const SAMPLE_MONDAY = '2026-12-21';
const SAMPLE_FRIDAY = '2026-12-18';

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

  const [car, tiers, weekend] = await Promise.all([
    apiRequest<{ car: { make: string; model: string; year: number; currency: string; dailyPriceMinor: number } }>(
      `/cars/mine/${encoded}`,
      { token },
    ),
    apiRequest<{ weeklyPercent: number; monthlyPercent: number }>(`/cars/${encoded}/long-stay`),
    apiRequest<{ weekendPercent: number }>(`/cars/${encoded}/weekend`),
  ]);
  if (!car.ok || !tiers.ok || !weekend.ok) {
    notFound();
  }
  const { make, model, year, currency, dailyPriceMinor } = car.data.car;
  const weekendPercent = weekend.data.weekendPercent;
  const weekendDaily = weekendDailyMinor(dailyPriceMinor, weekendPercent);
  const weekendTrip = rentalPrice(dailyPriceMinor, 3, tiers.data, SAMPLE_FRIDAY, weekendPercent);
  const week = rentalPrice(dailyPriceMinor, 7, tiers.data, SAMPLE_MONDAY, weekendPercent);
  const month = rentalPrice(dailyPriceMinor, 28, tiers.data, SAMPLE_MONDAY, weekendPercent);

  return (
    <div className="container page" style={{ maxWidth: 720 }}>
      <p className="hint">
        <Link href="/owner">&larr; Your cars</Link>
      </p>
      <h1>
        Pricing: {year} {make} {model}
      </h1>
      <p className="section-intro">
        Your daily price is {formatMoney(dailyPriceMinor, currency)}. Here you can charge more (or less) for weekends and
        offer renters a lower price for longer rentals. Bookings that already exist keep their price.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <form action={saveWeekendAction} className="form-panel">
        <h2>Weekend price</h2>
        <input type="hidden" name="carId" value={id} />
        <div className="field">
          <label htmlFor="weekendPercent">Saturdays and Sundays cost this much more or less (%)</label>
          <input id="weekendPercent" name="weekendPercent" type="number" min={-50} max={100} step={1} defaultValue={weekendPercent} required />
          <p className="hint">
            0 means no change. 20 means 20% more, -20 means 20% less. Today a weekend day costs{' '}
            {formatMoney(weekendDaily, currency)}. Each day of a rental is priced by its own date.
          </p>
        </div>
        <button type="submit" className="btn btn-primary">
          Save the weekend price
        </button>
      </form>

      <form action={saveLongStayAction} className="form-panel">
        <h2>Long-rental discounts</h2>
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

      <h2>What renters pay for the rental</h2>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Example</th>
              <th className="num">Renter pays</th>
              <th className="num">Of which a discount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Monday to Friday (4 weekdays)</td>
              <td className="num">{formatMoney(dailyPriceMinor * 4, currency)}</td>
              <td className="num">-</td>
            </tr>
            <tr>
              <td>Friday to Monday (1 weekday, 2 weekend days)</td>
              <td className="num">{formatMoney(weekendTrip.subtotalMinor, currency)}</td>
              <td className="num">-</td>
            </tr>
            <tr>
              <td>A week from a Monday (7 days)</td>
              <td className="num">{formatMoney(week.subtotalMinor, currency)}</td>
              <td className="num">{week.discountMinor > 0 ? formatMoney(week.discountMinor, currency) : '-'}</td>
            </tr>
            <tr>
              <td>Four weeks from a Monday (28 days)</td>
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