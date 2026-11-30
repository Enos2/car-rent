// Project: Via Nostra
// File: frontend/app/account/settings/actions.ts
// Purpose: The server-side logic behind the account settings: save the profile,
//          change the password (this device gets a fresh login), log out of every
//          device, and delete the account.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { describeError, field, runApiAction, withMessage } from '@/lib/action-helpers';
import { clearSession, getToken, setSession } from '@/lib/session';

const BACK = '/account/settings';

export async function updateProfileAction(formData: FormData): Promise<void> {
  await runApiAction({
    path: '/account/profile',
    method: 'PATCH',
    body: { fullName: field(formData, 'fullName'), phone: field(formData, 'phone') },
    back: BACK,
    notice: 'Your details were saved.',
  });
}

export async function changePasswordAction(formData: FormData): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const newPassword = String(formData.get('newPassword') ?? '');
  if (newPassword !== String(formData.get('confirmPassword') ?? '')) {
    redirect(withMessage(BACK, 'error', 'The new passwords do not match.'));
  }

  const result = await apiRequest<{ accessToken: string; expiresInSeconds: number }>(
    '/account/change-password',
    {
      method: 'POST',
      token,
      body: { currentPassword: String(formData.get('currentPassword') ?? ''), newPassword },
    },
  );
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    redirect(withMessage(BACK, 'error', describeError(result.error)));
  }

  await setSession(result.data.accessToken, result.data.expiresInSeconds);
  redirect(withMessage(BACK, 'notice', 'Password changed. Every other device was logged out.'));
}

export async function logoutEverywhereAction(): Promise<void> {
  const token = await getToken();
  if (token) {
    await apiRequest('/account/logout-everywhere', { method: 'POST', token });
  }
  await clearSession();
  redirect('/login');
}

export async function deleteAccountAction(formData: FormData): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const result = await apiRequest('/account/delete', {
    method: 'POST',
    token,
    body: {
      password: String(formData.get('password') ?? ''),
      confirm: field(formData, 'confirm'),
    },
  });
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    redirect(withMessage(BACK, 'error', describeError(result.error)));
  }
  await clearSession();
  redirect('/');
}

// File: frontend/app/account/settings/actions.ts
// END OF FILE