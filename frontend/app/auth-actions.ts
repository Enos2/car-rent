// Project: Via Nostra
// File: frontend/app/auth-actions.ts
// Purpose: The server-side logic behind the account email pages: ask for a password
//          reset link, choose a new password, confirm an email address, and ask for a
//          new confirmation email.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { describeError, field, runApiAction, withMessage } from '@/lib/action-helpers';

export type EmailFormState =
  | { message?: string; done?: boolean; fieldErrors?: Record<string, string> }
  | undefined;

export async function forgotPasswordAction(
  _previous: EmailFormState,
  formData: FormData,
): Promise<EmailFormState> {
  const result = await apiRequest('/auth/forgot-password', {
    method: 'POST',
    body: { email: field(formData, 'email') },
  });
  if (!result.ok) {
    return { message: describeError(result.error) };
  }
  return { done: true };
}

export async function resetPasswordAction(
  _previous: EmailFormState,
  formData: FormData,
): Promise<EmailFormState> {
  const password = String(formData.get('password') ?? '');
  if (password !== String(formData.get('confirmPassword') ?? '')) {
    return {
      message: 'Please fix the highlighted fields.',
      fieldErrors: { confirmPassword: 'The passwords do not match.' },
    };
  }
  const result = await apiRequest('/auth/reset-password', {
    method: 'POST',
    body: { token: field(formData, 'token'), password },
  });
  if (!result.ok) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues ?? []) {
      fieldErrors[issue.field] ??= issue.message;
    }
    return {
      message: Object.keys(fieldErrors).length > 0 ? 'Please fix the highlighted fields.' : describeError(result.error),
      fieldErrors,
    };
  }
  return { done: true };
}

export async function verifyEmailAction(formData: FormData): Promise<void> {
  const result = await apiRequest('/auth/verify-email', {
    method: 'POST',
    body: { token: field(formData, 'token') },
  });
  if (!result.ok) {
    redirect(withMessage('/verify-email', 'error', describeError(result.error)));
  }
  redirect(withMessage('/verify-email', 'notice', 'Your email address is confirmed. Thank you.'));
}

export async function resendVerificationAction(): Promise<void> {
  await runApiAction({
    path: '/auth/verify-email/send',
    back: '/account',
    notice: 'We sent you a new confirmation link. Check your inbox.',
  });
}

// File: frontend/app/auth-actions.ts
// END OF FILE