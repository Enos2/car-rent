// Project: Via Nostra
// File: frontend/app/account/emails/actions.ts
// Purpose: The server-side logic behind the email settings form: it sends which kinds
//          of notification the person wants by email (ticked or not) to the backend.

'use server';

import { runApiAction } from '@/lib/action-helpers';

export async function saveEmailPreferencesAction(formData: FormData): Promise<void> {
  const kinds = formData.getAll('knownKinds').map(String);
  const preferences = Object.fromEntries(
    kinds.map((kind) => [kind, formData.get(`kind-${kind}`) === 'on']),
  );
  await runApiAction({
    path: '/account/email-preferences',
    method: 'PUT',
    body: { preferences },
    back: '/account/emails',
    notice: 'Your email settings were saved.',
  });
}

// File: frontend/app/account/emails/actions.ts
// END OF FILE