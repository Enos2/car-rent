// Project: Via Nostra
// File: frontend/app/rent/page.tsx
// Purpose: The cities where cars can be rented, each linking to its own page.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import '../info.css';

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
    <>
      <section className="banner">
        <div className="container">
          <h1>Car rental by city</h1>
          <p>Follow the sign to your city. Every car there was checked at a local hub.</p>
        </div>
      </section>
      <div className="container page" style={{ maxWidth: 720, color: '#ffffff' }}>
        {!result.ok ? <div className="alert">{result.error.message}</div> : null}
        {result.ok && cities.size === 0 ? <p className="hint">No hubs are open yet.</p> : null}
        {cities.size > 0 ? (
          <nav className="sign" aria-label="Cities">
            <h2>Cities with hubs</h2>
            {[...cities.entries()].map(([city, count]) => (
              <Link key={city} href={`/rent/${encodeURIComponent(city)}`}>
                {city}
                <small>
                  {count} {count === 1 ? 'car' : 'cars'}
                </small>
              </Link>
            ))}
          </nav>
        ) : null}
      </div>
    </>
  );
}

// File: frontend/app/rent/page.tsx
// END OF FILE