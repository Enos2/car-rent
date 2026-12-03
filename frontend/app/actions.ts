// Project: Via Nostra
// File: frontend/app/actions.ts
// Purpose: The server-side logic behind the sign-up, login and logout forms. It talks
//          to the backend and stores the login token in a secure cookie. Login has
//          two steps when the person uses two-factor login: the password, then the
//          code. Sign-up requires accepting the terms and conditions.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import type { ApiError, AuthResponse } from '@/lib/api';
import { clearSession, setSession } from '@/lib/session';

export type FormState =
  | {
      message?: string;
      fieldErrors?: Record<string, string>;
      values?: Record<string, string>;
      mfaToken?: string;
    }
  | undefined;

function toFormState(error: ApiError, values: Record<string, string>): FormState {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues ?? []) {
    if (!fieldErrors[issue.field]) {
      fieldErrors[issue.field] = issue.message;
    }
  }
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  return {
    message: hasFieldErrors ? 'Please fix the highlighted fields.' : error.message,
    fieldErrors,
    values,
  };
}

function text(formData: FormData, name: string): string {
  return String(formData.get(name) ?? '');
}

export async function loginAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const email = text(formData, 'email');
  const result = await apiRequest<AuthResponse | { mfaRequired: true; mfaToken: string }>(
    '/auth/login',
    {
      method: 'POST',
      body: { email, password: text(formData, 'password') },
    },
  );

  if (!result.ok) {
    return toFormState(result.error, { email });
  }
  if ('mfaRequired' in result.data) {
    return { mfaToken: result.data.mfaToken, values: { email } };
  }

  await setSession(result.data.accessToken, result.data.expiresInSeconds);
  redirect('/account');
}

// The second step of login: the code from the authenticator app, or a recovery code.
export async function mfaLoginAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const mfaToken = text(formData, 'mfaToken');
  const result = await apiRequest<AuthResponse>('/auth/mfa/verify', {
    method: 'POST',
    body: { mfaToken, code: text(formData, 'code').trim() },
  });

  if (!result.ok) {
    const expired = result.status === 401 && result.error.message.toLowerCase().includes('expired');
    return expired ? { message: result.error.message } : { mfaToken, message: result.error.message };
  }

  await setSession(result.data.accessToken, result.data.expiresInSeconds);
  redirect('/account');
}

export async function registerAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const email = text(formData, 'email');
  const fullName = text(formData, 'fullName');
  const companyName = text(formData, 'companyName').trim();
  const accountType = text(formData, 'accountType') === 'company' ? 'company' : 'individual';
  const roles = formData.getAll('roles').map(String);
  const password = text(formData, 'password');
  const values = { email, fullName, companyName };

  if (password !== text(formData, 'confirmPassword')) {
    return {
      message: 'Please fix the highlighted fields.',
      fieldErrors: { confirmPassword: 'The passwords do not match.' },
      values,
    };
  }
  if (formData.get('acceptTerms') !== 'on') {
    return {
      message: 'Please fix the highlighted fields.',
      fieldErrors: { acceptTerms: 'You must accept the terms and conditions.' },
      values,
    };
  }

  const result = await apiRequest<AuthResponse>('/auth/register', {
    method: 'POST',
    body: {
      email,
      password,
      fullName,
      accountType,
      roles,
      acceptTerms: true,
      ...(accountType === 'company' ? { companyName } : {}),
    },
  });

  if (!result.ok) {
    return toFormState(result.error, values);
  }

  await setSession(result.data.accessToken, result.data.expiresInSeconds);
  redirect('/account');
}

export async function logoutAction(): Promise<void> {
  await clearSession();
  redirect('/');
}

// File: frontend/app/actions.ts
// END OF FILE