// Project: Via Nostra
// File: frontend/app/bookings/[id]/roadside/page.tsx
// Purpose: What to do after an accident or breakdown during a rental, with emergency
//          numbers, the car's plate and the hub with its phone number and directions.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { requireUser } from '@/lib/session';
import type { BookingResponse } from '@/lib/types';

export const metadata: Metadata = { title: 'Problem on the road' };

const STEPS = [
  'Get to a safe place, switch on the hazard lights and check whether anyone is hurt.',
  'If someone is hurt or there is danger, call the emergency number first.',
  'Report an accident or theft to the police, and keep the report number.',
  'Take photos of the car, the place and any other vehicle. Do not admit fault or pay anyone privately.',
  'Tell the hub and report the problem on your booking as soon as you can.',
  'Do not have the car repaired or towed away without agreement from the hub, unless the police require it.',
];

export default async function RoadsidePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { token } = await requireUser();
  const result = await apiRequest<BookingResponse>(`/bookings/${encodeURIComponent(id)}`, { token });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) {
      notFound();
    }
    return <div className="alert">{result.error.message}</div>;
  }
  const { booking, hub } = result.data;
  const map = hub
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${hub.name}, ${hub.address}, ${hub.city}`)}`
    : null;

  return (
    <div className="container page" style={{ maxWidth: 720 }}>
      <h1>Problem on the road?</h1>
      <p>
        {booking.carMake} {booking.carModel}, plate <strong>{booking.plateNumber}</strong>
      </p>
      <p className="alert">
        Emergency in Kenya: call <a href="tel:999">999</a> or <a href="tel:112">112</a>.
      </p>
      <ol>
        {STEPS.map((step) => (
          <li key={step} style={{ marginBottom: 8 }}>
            {step}
          </li>
        ))}
      </ol>
      {hub && map ? (
        <div className="form-panel">
          <h2>{hub.name}</h2>
          <p>
            {hub.address}, {hub.city}
          </p>
          <p className="hint">{hub.openingHours ? `Open ${hub.openingHours}` : 'Opening hours not listed'}</p>
          {hub.contactPhone ? (
            <p>
              <a href={`tel:${hub.contactPhone.replace(/\s/g, '')}`} className="btn btn-small">
                Call the hub: {hub.contactPhone}
              </a>
            </p>
          ) : null}
          <a href={map} target="_blank" rel="noreferrer" className="btn btn-ghost btn-small">
            Directions
          </a>
        </div>
      ) : null}
      <div className="actions">
        <Link href={`/bookings/${booking.id}`} className="btn">
          Report it on your booking
        </Link>
        <Link href="/help" className="btn btn-ghost">
          Contact support
        </Link>
      </div>
    </div>
  );
}

// File: frontend/app/bookings/[id]/roadside/page.tsx
// END OF FILE