// Project: Via Nostra
// File: frontend/app/forgot-password/page.tsx
// Purpose: The "forgot password" page: the person types their email and we send a
//          reset link if there is an account. The answer is always the same, so it
//          never reveals which emails have accounts.

'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { forgotPasswordAction } from '@/app/auth-actions';

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(forgotPasswordAction, undefined);

  return (
    <div className="form-wrap">
      <form className="form-card" action={formAction}>
        <h1>Forgot your password?</h1>
        <p className="sub">Enter your email and we will send you a link to choose a new one.</p>

        {state?.message ? <div className="alert">{state.message}</div> : null}
        {state?.done ? (
          <div className="notice">
            If there is an account with that email, we sent a link. It works for one hour. Check your
            spam folder too.
          </div>
        ) : null}

        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </div>

        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Sending...' : 'Send reset link'}
        </button>

        <p className="form-footer">
          Remembered it? <Link href="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}

// File: frontend/app/forgot-password/page.tsx
// END OF FILE