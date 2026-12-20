// Project: Via Nostra
// File: frontend/app/alert-actions.ts
// Purpose: The server-side logic behind availability alerts: ask to be told when a booked car
//          becomes free on some dates (from the car's page), and remove an alert (from the alerts
//          page). The API checks everything again and its message is shown if it refuses.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function createAlertAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  await runApiAction({
    path: `/cars/${carId}/alerts`,
    body: { startDate: field(formData, 'startDate'), endDate: field(formData, 'endDate') },
    back: `/cars/${carId}`,
    notice: 'Done. We will tell you as soon as those dates are free.',
  });
}

export async function removeAlertAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/alerts/${encodeURIComponent(field(formData, 'id'))}`,
    method: 'DELETE',
    back: '/alerts',
    notice: 'The alert was removed.',
  });
}

// File: frontend/app/alert-actions.ts
// END OF FILE