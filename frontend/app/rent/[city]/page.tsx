// Project: Via Nostra
// File: frontend/app/rent/[city]/page.tsx
// Purpose: One city's page for renters and search engines: the cheapest cars there first
//          with the starting price, the hubs with directions, and common questions.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import CarCard from '@/components/CarCard';
import { apiRequest } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import type { CarSearchResponse } from '@/lib/types';
import '../../info.css';

type Props = { params: Promise<{ city: string }> };

type Hub = { id: string; name: string; city: string; address: string; openingHours: string | null; mapUrl: string };

const QUESTIONS = [
  {
    question: 'What do I need to rent a car?',
    answer: 'An account with a confirmed email address and a verified identity. Bring your ID to the hub.',
  },
  {
    question: 'Where do I collect the car?',
    answer: 'At the hub shown on the car\u2019s page. You return it to the same hub.',
  },
  {
    question: 'Is there a deposit?',
    answer: 'Yes, a refundable one. Its amount is shown on each car before you book.',
  },
];

// The city as our hubs spell it and its hubs, or null when we have no hub there.
async function findCity(params: Props['params']): Promise<{ city: string; hubs: Hub[] } | null> {
  const wanted = decodeURIComponent((await params).city).toLowerCase();
  const result = await apiRequest<{ items: Hub[] }>('/hubs/directory');
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  const hubs = result.data.items.filter((hub) => hub.city.toLowerCase() === wanted);
  return hubs[0] ? { city: hubs[0].city, hubs } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const city = (await findCity(params))?.city;
  return city
    ? {
        title: `Car rental in ${city}`,
        description: `Rent a car in ${city}. Every car is checked at a hub and your payment is held safely.`,
      }
    : { title: 'City not found' };
}

export default async function CityPage({ params }: Props) {
  const found = await findCity(params);
  if (!found) {
    notFound();
  }
  const { city, hubs } = found;
  const result = await apiRequest<CarSearchResponse>(`/cars?city=${encodeURIComponent(city)}&sort=price_asc&limit=12`);
  const cheapest = result.ok ? result.data.items[0] : undefined;

  return (
    <>
      <section className="banner">
        <div className="container">
          <h1>Car rental in {city}</h1>
          <p>Every car is checked at a hub, and your payment is held safely until you confirm you received the car.</p>
          {cheapest ? (
            <p className="plate-big" style={{ color: 'var(--navy)', marginTop: 20, marginBottom: 0, fontSize: '1.6rem' }}>
              From {formatMoney(cheapest.dailyPriceMinor, cheapest.currency)} a day
            </p>
          ) : null}
        </div>
      </section>
      <div className="container page">
        <p className="hint">
          <Link href="/rent">&larr; All cities</Link>
        </p>
        {!result.ok ? (
          <div className="alert">{result.error.message}</div>
        ) : result.data.items.length === 0 ? (
          <div className="empty">
            <p>No cars are available in {city} right now.</p>
            <Link href="/earn" className="btn">
              Offer your car
            </Link>
          </div>
        ) : (
          <>
            <div className="car-grid">
              {result.data.items.map((car) => (
                <CarCard key={car.id} car={car} />
              ))}
            </div>
            <div className="actions">
              <Link href={`/cars?city=${encodeURIComponent(city)}`} className="btn">
                Search all cars and dates in {city}
              </Link>
            </div>
          </>
        )}

        <h2 style={{ marginTop: 32 }}>Where to collect in {city}</h2>
        <div className="row-list">
          {hubs.map((hub) => (
            <div className="row-card" key={hub.id}>
              <div>
                <strong>{hub.name}</strong>
                <p>{hub.address}</p>
                <p className="hint">{hub.openingHours ? `Open ${hub.openingHours}` : 'Opening hours not listed'}</p>
              </div>
              <a href={hub.mapUrl} target="_blank" rel="noreferrer" className="btn btn-ghost btn-small">
                Directions
              </a>
            </div>
          ))}
        </div>

        <h2 style={{ marginTop: 32 }}>Common questions</h2>
        {QUESTIONS.map((item) => (
          <details key={item.question} style={{ marginBottom: 8 }}>
            <summary>{item.question}</summary>
            <p>{item.answer}</p>
          </details>
        ))}
      </div>
    </>
  );
}

// File: frontend/app/rent/[city]/page.tsx
// END OF FILE