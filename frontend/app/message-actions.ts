// Project: Via Nostra
// File: frontend/app/message-actions.ts
// Purpose: The server-side logic behind the "Send" button on a booking's conversation.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function sendMessageAction(formData: FormData): Promise<void> {
  const bookingId = encodeURIComponent(field(formData, 'bookingId'));
  await runApiAction({
    path: `/bookings/${bookingId}/messages`,
    body: { body: field(formData, 'body') },
    back: `/bookings/${bookingId}/messages`,
    notice: 'Sent.',
  });
}

// File: frontend/app/message-actions.ts
// END OF FILE