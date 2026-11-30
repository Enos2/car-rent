// Project: Via Nostra
// File: frontend/app/cars/page.tsx
// Purpose: The browse page: search the live cars by dates, city, make, price, gearbox,
//          fuel and seats, sort them, and page through the results. With dates, only
//          cars that are free on those dates appear, with the price for the period.

import type { Metadata } from 'next';
import Link from 'next/link';
import CarCard from '@/components/CarCard';
import Pager from '@/components/Pager';
import '@/components/search.css';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, todayIso } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { pageFrom } from '@/lib/paging';
import { DATE_PATTERN } from '@/lib/search';
import type { CarSearchPage } from '@/lib/search';

export const metadata: Metadata = { title: 'Browse cars' };

const PAGE_SIZE = 12;

export default async function CarsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const raw = await searchParams;
  const startRaw = firstParam(raw.startDate);
  const endRaw = firstParam(raw.endDate);
  const hasDates = DATE_PATTERN.test(startRaw) && DATE_PATTERN.test(endRaw);
  const oneDateOnly = Boolean(startRaw || endRaw) && !hasDates;

  const filters = {
    city: firstParam(raw.city),
    make: firstParam(raw.make),
    transmission: firstParam(raw.transmission),
    fuelType: firstParam(raw.fuelType),
    minSeats: firstParam(raw.minSeats),
    maxPrice: firstParam(raw.maxPrice),
    sort: firstParam(raw.sort) || 'newest',
    startDate: hasDates ? startRaw : '',
    endDate: hasDates ? endRaw : '',
  };
  const page = pageFrom(firstParam(raw.page));

  const query = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String((page - 1) * PAGE_SIZE),
    sort: filters.sort,
  });
  if (filters.city) query.set('city', filters.city);
  if (filters.make) query.set('make', filters.make);
  if (filters.transmission) query.set('transmission', filters.transmission);
  if (filters.fuelType) query.set('fuelType', filters.fuelType);
  if (filters.minSeats) query.set('minSeats', filters.minSeats);
  if (filters.startDate && filters.endDate) {
    query.set('startDate', filters.startDate);
    query.set('endDate', filters.endDate);
  }
  const maxPrice = Number(filters.maxPrice);
  if (filters.maxPrice && Number.isFinite(maxPrice) && maxPrice > 0) {
    query.set('maxDailyPriceMinor', String(Math.round(maxPrice * 100)));
  }

  const result = await apiRequest<CarSearchPage>(`/cars?${query.toString()}`);
  const period = result.ok ? result.data.period : null;
  const today = todayIso();

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Browse cars</h1>
        {result.ok ? (
          <span className="hint">
            {result.data.total} {result.data.total === 1 ? 'car' : 'cars'}{' '}
            {period ? 'free on your dates' : 'available'}
          </span>
        ) : null}
      </div>

      {period ? (
        <p className="period-note">
          Free from <strong>{formatDate(period.startDate)}</strong> to{' '}
          <strong>{formatDate(period.endDate)}</strong> ({period.days} {period.days === 1 ? 'day' : 'days'}).
          Prices below are for the whole period.
        </p>
      ) : null}
      {oneDateOnly ? (
        <div className="callout">Choose both a pick-up date and a return date to see which cars are free.</div>
      ) : null}

      <form className="filters" method="get" action="/cars">
        <div>
          <label htmlFor="city">City</label>
          <input id="city" name="city" type="text" defaultValue={filters.city} />
        </div>
        <div>
          <label htmlFor="startDate">Pick-up</label>
          <input id="startDate" name="startDate" type="date" min={today} defaultValue={filters.startDate} />
        </div>
        <div>
          <label htmlFor="endDate">Return</label>
          <input id="endDate" name="endDate" type="date" min={filters.startDate || today} defaultValue={filters.endDate} />
        </div>
        <div>
          <label htmlFor="make">Make</label>
          <input id="make" name="make" type="text" defaultValue={filters.make} />
        </div>
        <div>
          <label htmlFor="transmission">Gearbox</label>
          <select id="transmission" name="transmission" defaultValue={filters.transmission}>
            <option value="">Any</option>
            <option value="automatic">Automatic</option>
            <option value="manual">Manual</option>
          </select>
        </div>
        <div>
          <label htmlFor="fuelType">Fuel</label>
          <select id="fuelType" name="fuelType" defaultValue={filters.fuelType}>
            <option value="">Any</option>
            <option value="petrol">Petrol</option>
            <option value="diesel">Diesel</option>
            <option value="hybrid">Hybrid</option>
            <option value="electric">Electric</option>
          </select>
        </div>
        <div>
          <label htmlFor="minSeats">Seats (at least)</label>
          <input id="minSeats" name="minSeats" type="number" min="1" max="20" defaultValue={filters.minSeats} />
        </div>
        <div>
          <label htmlFor="maxPrice">Max price per day</label>
          <input id="maxPrice" name="maxPrice" type="number" min="1" step="1" defaultValue={filters.maxPrice} />
        </div>
        <div>
          <label htmlFor="sort">Sort by</label>
          <select id="sort" name="sort" defaultValue={filters.sort}>
            <option value="newest">Newest</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      {!result.ok ? (
        <div className="alert">{result.error.issues?.[0]?.message ?? result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>{period ? 'No cars are free on those dates. Try other dates, or clear them.' : 'No cars match your search.'}</p>
          <Link href="/cars" className="btn btn-ghost">
            Clear the filters
          </Link>
        </div>
      ) : (
        <div className="car-grid">
          {result.data.items.map((car) => (
            <CarCard
              key={car.id}
              car={car}
              pricing={car.pricing}
              startDate={period?.startDate}
              endDate={period?.endDate}
            />
          ))}
        </div>
      )}

      {result.ok ? (
        <Pager
          basePath="/cars"
          params={filters}
          page={page}
          pageSize={PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/cars/page.tsx
// END OF FILE