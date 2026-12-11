// Project: Via Nostra
// File: frontend/app/owner/cars/[id]/calendar/page.tsx
// Purpose: An owner's calendar for one car: the dates they blocked (family use,
//          servicing), a form to block more, and a button to remove a block. Nobody can
//          book the car on blocked dates, and a block cannot cover dates that are
//          already booked.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { addBlockAction, removeBlockAction } from '@/app/owner/calendar-actions';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, todayIso } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Car calendar' };

type Block = { id: string; startDate: string; endDate: string; note: string | null };

export default async function CarCalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token } = await requireUser();
  const encoded = encodeURIComponent(id);

  const [car, blocks] = await Promise.all([
    apiRequest<{ car: { make: string; model: string; year: number; plateNumber: string } }>(
      `/cars/mine/${encoded}`,
      { token },
    ),
    apiRequest<{ items: Block[] }>(`/cars/${encoded}/blocks`, { token }),
  ]);
  if (!car.ok) {
    if (car.status === 0) {
      return (
        <div className="container page">
          <div className="alert">{car.error.message}</div>
        </div>
      );
    }
    notFound();
  }
  const today = todayIso();

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href="/owner">&larr; Your cars</Link>
      </p>
      <h1>
        Calendar: {car.data.car.year} {car.data.car.make} {car.data.car.model}
      </h1>
      <p className="section-intro">
        Block the days you need the car yourself, or when it is being serviced. Nobody can book it on
        those days, and it does not appear when renters search for them. Days that are already booked
        cannot be blocked.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <form action={addBlockAction} className="form-panel">
        <h2>Block dates</h2>
        <input type="hidden" name="carId" value={id} />
        <div className="form-grid">
          <Field label="Unavailable from" name="startDate" type="date" min={today} required />
          <Field
            label="Available again from"
            name="endDate"
            type="date"
            min={today}
            required
            hint="The first day it can be booked again."
          />
          <div className="wide">
            <Field label="Note for yourself (optional)" name="note" maxLength={200} />
          </div>
        </div>
        <button type="submit" className="btn btn-primary">
          Block these dates
        </button>
      </form>

      <h2>Blocked dates</h2>
      {!blocks.ok ? (
        <div className="alert">{blocks.error.message}</div>
      ) : blocks.data.items.length === 0 ? (
        <div className="empty">
          <p>You have not blocked any dates.</p>
        </div>
      ) : (
        <div className="row-list">
          {blocks.data.items.map((block) => (
            <div className="row-card" key={block.id}>
              <div>
                <strong>
                  {formatDate(block.startDate)} to {formatDate(block.endDate)}
                </strong>
                {block.note ? <p>{block.note}</p> : null}
              </div>
              <form action={removeBlockAction}>
                <input type="hidden" name="carId" value={id} />
                <input type="hidden" name="blockId" value={block.id} />
                <button type="submit" className="btn btn-ghost btn-small">
                  Remove
                </button>
              </form>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/owner/cars/[id]/calendar/page.tsx
// END OF FILE