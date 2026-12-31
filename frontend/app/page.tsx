// Project: Via Nostra
// File: frontend/app/page.tsx
// Purpose: The home page: a search by city and dates beside a road sign of the cities
//          with cars, the feed of promotions from verified owners, the newest cars, and
//          the route of a rental from booking to return.

import Link from 'next/link';
import CarCard from '@/components/CarCard';
import DateSearch from '@/components/DateSearch';
import FeedCard from '@/components/FeedCard';
import { apiRequest } from '@/lib/api';
import type { FeedResponse } from '@/lib/feed';
import type { CarSearchResponse } from '@/lib/types';

const steps = [
  {
    title: 'Book and pay',
    text: 'Choose a car and your dates. We hold your money, so the owner does not have it yet.',
  },
  {
    title: 'Collect at the hub',
    text: 'Our staff check your ID and record the car\u2019s condition. The owner is paid after you confirm you have it.',
  },
  {
    title: 'Drive, then return',
    text: 'Bring the car back to the same hub. Your deposit is refunded, less anything owed for damage or lateness.',
  },
];

export default async function HomePage() {
  const [feed, latest, hubs] = await Promise.all([
    apiRequest<FeedResponse>('/feed?limit=6'),
    apiRequest<CarSearchResponse>('/cars?limit=6&sort=newest'),
    apiRequest<{ items: Array<{ city: string; liveCars: number }> }>('/hubs/directory'),
  ]);
  // A city can have several hubs, so add their cars together and show the busiest first.
  const totals = new Map<string, number>();
  for (const hub of hubs.ok ? hubs.data.items : []) {
    totals.set(hub.city, (totals.get(hub.city) ?? 0) + hub.liveCars);
  }
  const cities = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const promotions = feed.ok ? feed.data.items : [];
  const cars = latest.ok ? latest.data.items : [];

  return (
    <>
      <section className="hero">
        <div className="container">
          <div className="hero-layout">
            <div>
              <h1>Rent the car you need. Share the car you own.</h1>
              <p>Every renter and owner is verified, and every car is inspected at one of our hubs.</p>
            </div>
            {cities.length > 0 ? (
              <nav className="sign" aria-label="Cities with cars">
                <h2>Where to?</h2>
                {cities.map(([city, count]) => (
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
          <div className="hero-search-row">
            <DateSearch />
          </div>
        </div>
      </section>

      {promotions.length > 0 ? (
        <section className="section">
          <div className="container">
            <div className="section-head">
              <h2>Fresh from owners</h2>
              <Link href="/feed" className="btn btn-ghost">
                See the full feed
              </Link>
            </div>
            <div className="car-grid">
              {promotions.map((item) => (
                <FeedCard key={item.promotionId} item={item} />
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section">
        <div className="container">
          <div className="section-head">
            <h2>Latest cars</h2>
            <Link href="/cars" className="btn btn-ghost">
              See all cars
            </Link>
          </div>
          {!latest.ok ? (
            <div className="alert">{latest.error.message}</div>
          ) : cars.length === 0 ? (
            <div className="empty">
              <p>No cars are live yet. Be one of the first owners on Via Nostra.</p>
              <Link href="/register" className="btn btn-primary">
                List your car
              </Link>
            </div>
          ) : (
            <div className="car-grid">
              {cars.map((car) => (
                <CarCard key={car.id} car={car} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="container">
          <h2>How it works</h2>
          <ol className="route">
            {steps.map((step) => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  );
}

// File: frontend/app/page.tsx
// END OF FILE