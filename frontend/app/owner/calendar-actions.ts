// Project: Via Nostra
// File: frontend/app/owner/calendar-actions.ts
// Purpose: The server-side logic behind the owner's calendar buttons: block a range of
//          dates on a car, and remove a block.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function addBlockAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  const note = field(formData, 'note');
  await runApiAction({
    path: `/cars/${carId}/blocks`,
    body: {
      startDate: field(formData, 'startDate'),
      endDate: field(formData, 'endDate'),
      ...(note ? { note } : {}),
    },
    back: `/owner/cars/${carId}/calendar`,
    notice: 'Those dates are blocked. Nobody can book the car on them.',
  });
}

export async function removeBlockAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  await runApiAction({
    path: `/cars/${carId}/blocks/${encodeURIComponent(field(formData, 'blockId'))}`,
    method: 'DELETE',
    back: `/owner/cars/${carId}/calendar`,
    notice: 'The block was removed. Those dates can be booked again.',
  });
}

// File: frontend/app/owner/calendar-actions.ts
// END OF FILE