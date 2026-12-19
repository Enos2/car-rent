// Project: Via Nostra
// File: frontend/app/admin/bookings/photo-actions.ts
// Purpose: The server-side logic behind the staff condition photos: add one or several
//          photos of the car at hand-over or at return (each sent on its own, stopping at
//          the first problem and saying how many went in), and remove a photo.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { describeError, field, runApiAction, withMessage } from '@/lib/action-helpers';
import { getToken } from '@/lib/session';

export async function uploadBookingPhotosAction(formData: FormData): Promise<void> {
  const bookingId = encodeURIComponent(field(formData, 'bookingId'));
  const stage = encodeURIComponent(field(formData, 'stage'));
  const back = `/admin/bookings/${bookingId}/photos`;

  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const files = formData.getAll('files').filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (files.length === 0) {
    redirect(withMessage(back, 'error', 'Choose at least one photo.'));
  }

  let added = 0;
  for (const file of files.slice(0, 12)) {
    const upload = new FormData();
    upload.append('file', file, file.name);
    const result = await apiRequest(`/admin/bookings/${bookingId}/photos?stage=${stage}`, {
      method: 'POST',
      token,
      formData: upload,
    });
    if (!result.ok) {
      if (result.status === 401) {
        redirect('/login');
      }
      redirect(withMessage(back, 'error', `${added > 0 ? `${added} added, then: ` : ''}${describeError(result.error)}`));
    }
    added += 1;
  }
  redirect(withMessage(back, 'notice', `${added} ${added === 1 ? 'photo' : 'photos'} added. The renter and the owner were told.`));
}

export async function removeBookingPhotoAction(formData: FormData): Promise<void> {
  const bookingId = encodeURIComponent(field(formData, 'bookingId'));
  await runApiAction({
    path: `/admin/bookings/${bookingId}/photos/${encodeURIComponent(field(formData, 'photoId'))}`,
    method: 'DELETE',
    back: `/admin/bookings/${bookingId}/photos`,
    notice: 'The photo was removed.',
  });
}

// File: frontend/app/admin/bookings/photo-actions.ts
// END OF FILE