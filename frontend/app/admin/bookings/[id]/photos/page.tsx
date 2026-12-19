// Project: Via Nostra
// File: frontend/app/admin/bookings/[id]/photos/page.tsx
// Purpose: The staff page for a booking's condition photos: the photos taken at hand-over
//          and at return, a form to add several at once (for hub managers assigned to the
//          hub), and a button to remove one the person added themselves. The renter and
//          the owner see the same photos.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { removeBookingPhotoAction, uploadBookingPhotosAction } from '@/app/admin/bookings/photo-actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { BOOKING_STATUS, firstParam, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireStaff } from '@/lib/session';

type Photo = { id: string; stage: 'handover' | 'return'; createdAt: string; mine: boolean };

const STAGES: Array<{ stage: 'handover' | 'return'; title: string; hint: string }> = [
  { stage: 'handover', title: 'At hand-over', hint: 'Photograph every side of the car, the interior, the dashboard (odometer and fuel) and any existing damage.' },
  { stage: 'return', title: 'At return', hint: 'Photograph the car from the same angles, and any new damage, before you record the return.' },
];

export default async function BookingPhotosStaffPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token, user } = await requireStaff('bookings.read');
  const encoded = encodeURIComponent(id);

  const [booking, photos] = await Promise.all([
    apiRequest<{ booking: { carMake: string; carModel: string; plateNumber: string; status: string } }>(`/admin/bookings/${encoded}`, { token }),
    apiRequest<{ items: Photo[] }>(`/admin/bookings/${encoded}/photos`, { token }),
  ]);
  if (!booking.ok || !photos.ok) {
    notFound();
  }
  const canAdd = user.permissions.includes('cars.inspect');
  const status = BOOKING_STATUS[booking.data.booking.status as keyof typeof BOOKING_STATUS];

  return (
    <div className="stack">
      <p className="hint">
        <Link href={`/admin/bookings/${id}`}>&larr; Back to the booking</Link>
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <div className="section-head">
        <h2 style={{ margin: 0 }}>
          Condition photos: {booking.data.booking.carMake} {booking.data.booking.carModel} ({booking.data.booking.plateNumber})
        </h2>
        {status ? <span className={status.badge}>{status.label}</span> : null}
      </div>

      {STAGES.map(({ stage, title, hint }) => {
        const items = photos.data.items.filter((photo) => photo.stage === stage);
        return (
          <div className="form-panel" key={stage}>
            <h3>
              {title} ({items.length} of 12)
            </h3>
            <p className="hint">{hint}</p>
            {items.length === 0 ? (
              <p className="hint">No photos yet.</p>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {items.map((photo) => (
                  <div key={photo.id} style={{ width: 200 }}>
                    <a href={`/admin/bookings/${id}/photos/${photo.id}`} target="_blank" rel="noreferrer">
                      <img
                        src={`/admin/bookings/${id}/photos/${photo.id}`}
                        alt={`${title}, ${formatDateTime(photo.createdAt)}`}
                        style={{ width: 200, height: 140, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
                        loading="lazy"
                      />
                    </a>
                    <p className="hint" style={{ fontSize: '0.75rem' }}>
                      {formatDateTime(photo.createdAt)}
                    </p>
                    {photo.mine ? (
                      <form action={removeBookingPhotoAction}>
                        <input type="hidden" name="bookingId" value={id} />
                        <input type="hidden" name="photoId" value={photo.id} />
                        <button type="submit" className="btn btn-ghost btn-small">
                          Remove
                        </button>
                      </form>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            {canAdd ? (
              <form action={uploadBookingPhotosAction} style={{ marginTop: 16 }}>
                <input type="hidden" name="bookingId" value={id} />
                <input type="hidden" name="stage" value={stage} />
                <div className="field">
                  <label htmlFor={`files-${stage}`}>Add photos (JPEG or PNG, several at once)</label>
                  <input id={`files-${stage}`} name="files" type="file" accept="image/jpeg,image/png" multiple required />
                </div>
                <button type="submit" className="btn btn-primary btn-small">
                  Add the photos
                </button>
              </form>
            ) : null}
          </div>
        );
      })}
      <p className="hint">
        You can only add photos to bookings at your own hub, and never to a booking you are part of. You can remove a
        photo you added until the rental is completed. {user.fullName}, every addition is recorded.
      </p>
    </div>
  );
}

// File: frontend/app/admin/bookings/[id]/photos/page.tsx
// END OF FILE