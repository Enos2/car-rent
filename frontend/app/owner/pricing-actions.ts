// Project: Via Nostra
// File: frontend/app/owner/pricing-actions.ts
// Purpose: The server-side logic behind the owner's pricing forms: save the long-rental
//          discounts of a car (the two percentages), and save its weekend price (a percentage
//          more or less for Saturdays and Sundays).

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

export async function saveWeekendAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  await runApiAction({
    path: `/cars/${carId}/weekend`,
    method: 'PUT',
    body: { weekendPercent: Number(field(formData, 'weekendPercent') || '0') },
    back: `/owner/cars/${carId}/pricing`,
    notice: 'Saved. The new weekend price applies to bookings made from now on.',
  });
}

// File: frontend/app/owner/pricing-actions.ts
// END OF FILE