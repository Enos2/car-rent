// Project: Via Nostra
// File: frontend/app/favourite-actions.ts
// Purpose: The server-side logic behind the Save button on a car's page: it saves the
//          car to the person's list, or removes it, and brings them back to the car.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function toggleFavouriteAction(formData: FormData): Promise<void> {
  const carId = encodeURIComponent(field(formData, 'carId'));
  const save = field(formData, 'save') === 'yes';
  await runApiAction({
    path: `/cars/${carId}/favourite`,
    method: save ? 'PUT' : 'DELETE',
    back: `/cars/${carId}`,
    notice: save ? 'Saved. Find it under Account, then Saved cars.' : 'Removed from your saved cars.',
  });
}

// File: frontend/app/favourite-actions.ts
// END OF FILE