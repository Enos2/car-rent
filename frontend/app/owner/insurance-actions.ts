// Project: Via Nostra
// File: frontend/app/owner/insurance-actions.ts
// Purpose: The server-side logic behind the owner's "upload the renewed policy" form: it
//          sends the file and its new end date to the API, which keeps it for a hub
//          manager to check.

'use server';

import { redirect } from 'next/navigation';
import { field, runApiAction, withMessage } from '@/lib/action-helpers';

export async function renewInsuranceAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  const expiresOn = field(formData, 'expiresOn');
  const back = `/owner/cars/${carId}/insurance`;

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    redirect(withMessage(back, 'error', 'Choose the insurance file first (a PDF or a photo).'));
  }
  const upload = new FormData();
  upload.append('file', file, file.name);

  await runApiAction({
    path: `/cars/${carId}/insurance?expiresOn=${encodeURIComponent(expiresOn)}`,
    formData: upload,
    back,
    notice: 'Sent. A hub manager will check it, and you will be told the result.',
  });
}

// File: frontend/app/owner/insurance-actions.ts
// END OF FILE