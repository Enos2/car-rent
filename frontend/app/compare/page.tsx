// Project: Via Nostra
// File: frontend/app/compare/page.tsx
// Purpose: Shows 2 or 3 cars side by side. The cars are named in the address, for
//          example /compare?id=...&id=..., so the comparison can be shared.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import type { CarDetailResponse, CarListing } from '@/lib/types';

export const metadata: Metadata = { title: 'Compare cars', robots: { index: false } };

const MAX_CARS = 3;

const ROWS: Array<{ label: string; value: (car: CarListing) => string }> = [
  { label: 'Price per day', value: (car) => formatMoney(car.dailyPriceMinor, car.currency) },
  { label: 'Deposit', value: (car) => formatMoney(car.depositMinor, car.currency) },
  { label: 'Year', value: (car) => String(car.year) },
  { label: 'Seats', value: (car) => String(car.seats) },
  { label: 'Gearbox', value: (car) => car.transmission },
  { label: 'Fuel', value: (car) => car.fuelType },
  { label: 'Rental length', value: (car) => `${car.minRentalDays} to ${car.maxRentalDays} days` },
  { label: 'Hub', value: (car) => `${car.hub.name}, ${car.hub.city}` },
  { label: 'Owner', value: (car) => car.owner.displayName },
];

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const { id } = await searchParams;
  const ids = [...new Set([id ?? []].flat())].slice(0, MAX_CARS);
  const results = await Promise.all(
    ids.map((carId) => apiRequest<CarDetailResponse>(`/cars/${encodeURIComponent(carId)}`)),
  );
  // A car that is no longer live is left out.
  const cars = results.flatMap((result) => (result.ok ? [result.data.car] : []));

  return (
    <div className="container page">
      <p className="hint">
        <Link href="/favourites">&larr; Saved cars</Link>
      </p>
      <h1>Compare cars</h1>
      {cars.length < 2 ? (
        <div className="empty">
          <p>Choose 2 or 3 cars that are still available from your saved cars.</p>
          <Link href="/favourites" className="btn btn-primary">
            Go to saved cars
          </Link>
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th />
                {cars.map((car) => (
                  <th key={car.id} style={{ textAlign: 'left', padding: 8 }}>
                    <Link href={`/cars/${car.id}`}>
                      {car.make} {car.model}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.label} style={{ borderTop: '1px solid #d9e0e8' }}>
                  <th scope="row" style={{ textAlign: 'left', padding: 8 }}>
                    {row.label}
                  </th>
                  {cars.map((car) => (
                    <td key={car.id} style={{ padding: 8 }}>
                      {row.value(car)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// File: frontend/app/compare/page.tsx
// END OF FILE