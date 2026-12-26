// Project: Via Nostra
// File: frontend/app/rent/page.tsx
// Purpose: The cities where cars can be rented, each linking to its own page.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';

export const metadata: Metadata = {
  title: 'Car rental by city',
  description: 'Choose your city and rent a car that was checked at a local hub.',
};

export default async function RentPage() {
  const result = await apiRequest<{ items: Array<{ city: string; liveCars: number }> }>('/hubs/directory');

  // A city can have several hubs, so add their cars together.
  const cities = new Map<string, number>();
  for (const hub of result.ok ? result.data.items : []) {
    cities.set(hub.city, (cities.get(hub.city) ?? 0) + hub.liveCars);
  }

  return (
    <div className="container page" style={{ maxWidth: 720 }}>
      <h1>Car rental by city</h1>
      {!result.ok ? <div className="alert">{result.error.message}</div> : null}
      {result.ok && cities.size === 0 ? <p className="hint">No hubs are open yet.</p> : null}
      <div className="row-list">
        {[...cities.entries()].map(([city, count]) => (
          <div className="row-card" key={city}>
            <strong>
              <Link href={`/rent/${encodeURIComponent(city)}`}>Car rental in {city}</Link>
            </strong>
            <span className="hint">
              {count} {count === 1 ? 'car' : 'cars'} available
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// File: frontend/app/rent/page.tsx
// END OF FILE