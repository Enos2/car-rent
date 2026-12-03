// Project: Via Nostra
// File: frontend/app/account/sessions/actions.ts
// Purpose: The server-side logic behind the button that logs out one of the phones where
//          the person is logged in.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function endSessionAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: `/account/sessions/${encodeURIComponent(field(formData, 'id'))}`,
    method: 'DELETE',
    back: '/account/sessions',
    notice: 'That device was logged out.',
  });
}

// File: frontend/app/account/sessions/actions.ts
// END OF FILE