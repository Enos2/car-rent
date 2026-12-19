// Project: Via Nostra
// File: frontend/app/bookings/[id]/photos/page.tsx
// Purpose: The condition photos of a booking for the renter and the owner: what the car
//          looked like when it was handed over and when it came back, taken by the hub's
//          staff. They are the evidence to point to if there is a disagreement about damage.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Condition photos' };

type Photo = { id: string; stage: 'handover' | 'return'; createdAt: string };

export default async function BookingPhotosPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { token, user } = await requireUser();
  const encoded = encodeURIComponent(id);

  const [booking, photos] = await Promise.all([
    apiRequest<{ booking: { carMake: string; carModel: string; startDate: string; endDate: string; renterId: string } }>(
      `/bookings/${encoded}`,
      { token },
    ),
    apiRequest<{ items: Photo[] }>(`/bookings/${encoded}/photos`, { token }),
  ]);
  if (!booking.ok || !photos.ok) {
    notFound();
  }
  const info = booking.data.booking;
  const back = info.renterId === user.id ? `/bookings/${id}` : '/owner/bookings';

  return (
    <div className="container page">
      <p className="hint">
        <Link href={back}>&larr; Back to the booking</Link>
      </p>
      <h1>
        Condition photos: {info.carMake} {info.carModel}
      </h1>
      <p className="hint">
        {formatDate(info.startDate)} to {formatDate(info.endDate)}. The hub&apos;s staff photograph the car when it is
        handed over and when it comes back.
      </p>

      {(['handover', 'return'] as const).map((stage) => {
        const items = photos.data.items.filter((photo) => photo.stage === stage);
        return (
          <div key={stage} style={{ marginBottom: 24 }}>
            <h2>{stage === 'handover' ? 'When the car was handed over' : 'When the car came back'}</h2>
            {items.length === 0 ? (
              <p className="hint">{stage === 'handover' ? 'No photos have been added yet.' : 'No return photos have been added yet.'}</p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {items.map((photo) => (
                  <div key={photo.id} style={{ width: 240 }}>
                    <a href={`/bookings/${id}/photos/${photo.id}`} target="_blank" rel="noreferrer">
                      <img
                        src={`/bookings/${id}/photos/${photo.id}`}
                        alt={`${stage === 'handover' ? 'Hand-over' : 'Return'} photo`}
                        style={{ width: 240, height: 170, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
                        loading="lazy"
                      />
                    </a>
                    <p className="hint" style={{ fontSize: '0.75rem' }}>
                      {formatDateTime(photo.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <p className="hint">
        Disagree about damage? <Link href={`/disputes/new?booking=${encodeURIComponent(id)}`}>Report a problem</Link> and
        point to these photos.
      </p>
    </div>
  );
}

// File: frontend/app/bookings/[id]/photos/page.tsx
// END OF FILE