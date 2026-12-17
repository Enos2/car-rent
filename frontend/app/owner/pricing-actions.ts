// Project: Via Nostra
// File: frontend/app/owner/pricing-actions.ts
// Purpose: The server-side logic behind the owner's long-rental discount form: it sends the
//          two percentages for a car to the API.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function saveLongStayAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  await runApiAction({
    path: `/cars/${carId}/long-stay`,
    method: 'PUT',
    body: {
      weeklyPercent: Number(field(formData, 'weeklyPercent') || '0'),
      monthlyPercent: Number(field(formData, 'monthlyPercent') || '0'),
    },
    back: `/owner/cars/${carId}/pricing`,
    notice: 'Saved. The new discounts apply to bookings made from now on.',
  });
}

// File: frontend/app/owner/pricing-actions.ts
// END OF FILE