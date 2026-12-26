// Project: Via Nostra
// File: frontend/app/favourites/page.tsx
// Purpose: The person's saved cars, newest first. Only cars that can be booked right now
//          are listed, so a car that was paused or removed disappears by itself.
//          Ticked cars can be compared side by side.

import type { Metadata } from 'next';
import Link from 'next/link';
import CarCard from '@/components/CarCard';
import Pager from '@/components/Pager';
import { apiRequest } from '@/lib/api';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { pageFrom } from '@/lib/paging';
import { requireUser } from '@/lib/session';
import type { CarListing } from '@/lib/types';

export const metadata: Metadata = { title: 'Saved cars' };

const PAGE_SIZE = 12;

export default async function FavouritesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;
  const page = pageFrom(firstParam(query.page));

  const result = await apiRequest<{ items: CarListing[]; total: number }>(
    `/favourites?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
    { token },
  );

  return (
    <div className="container page">
      <p className="hint">
        <Link href="/account">&larr; My account</Link>
      </p>
      <div className="section-head">
        <h1>Saved cars</h1>
        {result.ok ? <span className="hint">{result.data.total} saved</span> : null}
      </div>

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>You have not saved any cars yet. Open a car and press Save to keep it here.</p>
          <Link href="/cars" className="btn btn-primary">
            Browse cars
          </Link>
        </div>
      ) : (
        <form action="/compare" method="get">
          <div className="car-grid">
            {result.data.items.map((car) => (
              <div key={car.id}>
                <CarCard car={car} />
                <label className="hint">
                  <input type="checkbox" name="id" value={car.id} /> Compare
                </label>
              </div>
            ))}
          </div>
          <div className="actions">
            <button type="submit" className="btn">
              Compare selected (2 or 3)
            </button>
          </div>
        </form>
      )}

      {result.ok ? (
        <Pager basePath="/favourites" params={{}} page={page} pageSize={PAGE_SIZE} total={result.data.total} />
      ) : null}
    </div>
  );
}

// File: frontend/app/favourites/page.tsx
// END OF FILE