// Project: Via Nostra
// File: frontend/app/bookings/[id]/agreement/actions.ts
// Purpose: Records that the renter accepts the rental agreement.

'use server';

import { revalidatePath } from 'next/cache';
import { field, runApiAction } from '@/lib/action-helpers';

export async function acceptAgreementAction(formData: FormData): Promise<void> {
  const id = encodeURIComponent(field(formData, 'bookingId'));
  // The reminder above the page must disappear, so draw the frame again too.
  revalidatePath('/bookings/[id]', 'layout');
  await runApiAction({
    path: `/bookings/${id}/agreement/accept`,
    body: { version: field(formData, 'version') },
    back: `/bookings/${id}/agreement`,
    notice: 'You accepted the agreement.',
  });
}

// File: frontend/app/bookings/[id]/agreement/actions.ts
// END OF FILE