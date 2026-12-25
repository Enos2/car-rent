// Project: Via Nostra
// File: frontend/app/account/security/actions.ts
// Purpose: Starts, turns on and turns off two-factor login.

'use server';

import { apiRequest } from '@/lib/api';
import { describeError, field } from '@/lib/action-helpers';
import { getToken, setSession } from '@/lib/session';

export type SecurityState =
  | { error?: string; secret?: string; qrDataUrl?: string; recoveryCodes?: string[]; turnedOff?: boolean }
  | undefined;

type Session = { accessToken: string; expiresInSeconds: number };

export async function securityAction(previous: SecurityState, formData: FormData): Promise<SecurityState> {
  const token = await getToken();
  if (!token) {
    return { error: 'Your session has ended. Please log in again.' };
  }
  const step = field(formData, 'step');

  if (step === 'setup') {
    const result = await apiRequest<{ secret: string; qrDataUrl: string }>('/account/mfa/setup', {
      method: 'POST',
      token,
    });
    return result.ok
      ? { secret: result.data.secret, qrDataUrl: result.data.qrDataUrl }
      : { error: describeError(result.error) };
  }

  if (step === 'enable') {
    const result = await apiRequest<Session & { recoveryCodes: string[] }>('/account/mfa/enable', {
      method: 'POST',
      token,
      body: { code: field(formData, 'code') },
    });
    if (!result.ok) {
      // Keep the QR code on screen so the person can try the next code.
      return { secret: previous?.secret, qrDataUrl: previous?.qrDataUrl, error: describeError(result.error) };
    }
    // The old login ends when two-factor login turns on, so save the new one.
    await setSession(result.data.accessToken, result.data.expiresInSeconds);
    return { recoveryCodes: result.data.recoveryCodes };
  }

  const result = await apiRequest<Session>('/account/mfa/disable', {
    method: 'POST',
    token,
    body: { password: String(formData.get('password') ?? ''), code: field(formData, 'code') },
  });
  if (!result.ok) {
    return { error: describeError(result.error) };
  }
  await setSession(result.data.accessToken, result.data.expiresInSeconds);
  return { turnedOff: true };
}

// File: frontend/app/account/security/actions.ts
// END OF FILE