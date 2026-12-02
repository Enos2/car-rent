// Project: Via Nostra
// File: frontend/app/lost-phone-actions.ts
// Purpose: The server-side logic behind the "I lost my phone" form at the code step of
//          login: it files a two-factor reset request for a super admin to decide.

'use server';

import { apiRequest } from '@/lib/api';
import { describeError } from '@/lib/action-helpers';

export type LostPhoneState = { message?: string; done?: boolean } | undefined;

export async function requestMfaResetAction(
  _previous: LostPhoneState,
  formData: FormData,
): Promise<LostPhoneState> {
  const note = String(formData.get('note') ?? '').trim();
  const result = await apiRequest('/auth/mfa/lost', {
    method: 'POST',
    body: {
      mfaToken: String(formData.get('mfaToken') ?? ''),
      ...(note ? { note } : {}),
    },
  });
  if (!result.ok) {
    return { message: describeError(result.error) };
  }
  return { done: true };
}

// File: frontend/app/lost-phone-actions.ts
// END OF FILE