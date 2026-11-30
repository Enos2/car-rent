// Project: Via Nostra
// File: frontend/components/ResetPasswordForm.tsx
// Purpose: The form for choosing a new password after clicking the link in the reset
//          email. When it works it tells the person to log in with the new password.

'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { resetPasswordAction } from '@/app/auth-actions';

export default function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(resetPasswordAction, undefined);

  if (state?.done) {
    return (
      <div className="form-card">
        <h1>Password changed</h1>
        <p className="sub">You can now log in with your new password. Every other device was logged out.</p>
        <Link href="/login" className="btn btn-primary" style={{ width: '100%', textAlign: 'center' }}>
          Log in
        </Link>
      </div>
    );
  }

  return (
    <form className="form-card" action={formAction}>
      <h1>Choose a new password</h1>
      <p className="sub">Pick a password you have not used elsewhere.</p>

      {state?.message ? <div className="alert">{state.message}</div> : null}
      <input type="hidden" name="token" value={token} />

      <div className="field">
        <label htmlFor="password">New password</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={64}
          required
        />
        <p className="hint">8 to 64 characters, with at least one letter and one number.</p>
        {state?.fieldErrors?.password ? <p className="field-error">{state.fieldErrors.password}</p> : null}
      </div>

      <div className="field">
        <label htmlFor="confirmPassword">Confirm new password</label>
        <input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required />
        {state?.fieldErrors?.confirmPassword ? (
          <p className="field-error">{state.fieldErrors.confirmPassword}</p>
        ) : null}
      </div>

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Saving...' : 'Save new password'}
      </button>
    </form>
  );
}

// File: frontend/components/ResetPasswordForm.tsx
// END OF FILE