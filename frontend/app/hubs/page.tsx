// Project: Via Nostra
// File: frontend/app/hubs/page.tsx
// Purpose: The public list of pick-up hubs, grouped by city: where each hub is (with a button that
//          opens it in Google Maps), when it is open, its phone number with a WhatsApp link, and
//          how many cars can be rented there right now, with a link to the cars of that city. A
//          car's page links to the card of its hub. It needs no login.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { whatsappChatUrl } from '@/lib/phone';

export const metadata: Metadata = { title: 'Pick-up hubs' };

type Hub = {
  id: string;
  name: string;
  city: string;
  countryCode: string;
  address: string;
  openingHours: string | null;
  contactPhone: string | null;
  liveCars: number;
  mapUrl: string;
};

export default async function HubsPage() {
  const result = await apiRequest<{ items: Hub[] }>('/hubs/directory');
  if (!result.ok) {
    return (
      <div className="container page">
        <div className="alert">{result.error.message}</div>
      </div>
    );
  }

  // Group the hubs by city, keeping the order the API gave.
  const cities = new Map<string, Hub[]>();
  for (const hub of result.data.items) {
    const group = cities.get(hub.city) ?? [];
    group.push(hub);
    cities.set(hub.city, group);
  }

  return (
    <div className="container page" style={{ maxWidth: 860 }}>
      <h1>Pick-up hubs</h1>
      <p className="section-intro">
        Every car is collected from and returned to one of our hubs, where our staff check your ID and the car. Bring your ID
        and arrive within the opening hours.
      </p>

      {cities.size === 0 ? (
        <div className="empty">
          <p>No hubs are open yet.</p>
        </div>
      ) : (
        [...cities.entries()].map(([city, hubs]) => (
          <section key={city} style={{ marginBottom: 28 }}>
            <div className="section-head">
              <h2 style={{ margin: 0 }}>{city}</h2>
              <Link href={`/cars?city=${encodeURIComponent(city)}`} className="btn btn-ghost btn-small">
                See cars in {city}
              </Link>
            </div>
            <div className="row-list">
              {hubs.map((hub) => {
                const chat = hub.contactPhone ? whatsappChatUrl(hub.contactPhone) : null;
                return (
                  <div className="row-card" id={hub.id} key={hub.id} style={{ alignItems: 'flex-start' }}>
                    <div>
                      <strong>{hub.name}</strong>
                      <p>{hub.address}</p>
                      <p className="hint">
                        {hub.openingHours ? `Open ${hub.openingHours}` : 'Opening hours not listed'}
                        {hub.contactPhone ? (
                          <>
                            {' '}
                            &middot; <a href={`tel:${hub.contactPhone.replace(/\s+/g, '')}`}>{hub.contactPhone}</a>
                            {chat ? (
                              <>
                                {' '}
                                &middot;{' '}
                                <a href={chat} target="_blank" rel="noreferrer">
                                  WhatsApp
                                </a>
                              </>
                            ) : null}
                          </>
                        ) : null}
                      </p>
                      <p className="hint">
                        {hub.liveCars} {hub.liveCars === 1 ? 'car' : 'cars'} to rent here now
                      </p>
                    </div>
                    <a href={hub.mapUrl} target="_blank" rel="noreferrer" className="btn btn-primary btn-small">
                      Directions
                    </a>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

// File: frontend/app/hubs/page.tsx
// END OF FILE