// Project: Via Nostra
// File: frontend/app/login/page.tsx
// Purpose: The login page: email and password, and then, for people who use two-factor
//          login, a second step for the 6-digit code from their authenticator app (or a
//          recovery code), with a way to ask for a reset after a lost phone. A link
//          helps with a forgotten password.

'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { loginAction, mfaLoginAction } from '@/app/actions';
import LostPhoneForm from '@/components/LostPhoneForm';

export default function LoginPage() {
  const [state, formAction, pending] = useActionState(loginAction, undefined);
  const [mfaState, mfaAction, mfaPending] = useActionState(mfaLoginAction, undefined);

  // Once the code step has been tried, its answer decides what to show. Without a token
  // the attempt expired, and the person starts again with the password.
  const mfaToken = mfaState ? mfaState.mfaToken : state?.mfaToken;
  const message = mfaState ? mfaState.message : state?.message;

  if (mfaToken) {
    return (
      <div className="form-wrap" style={{ flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <form className="form-card" action={mfaAction}>
          <h1>Enter your code</h1>
          <p className="sub">
            Open your authenticator app and type the 6-digit code for Via Nostra. Lost your phone? Use
            one of your recovery codes instead.
          </p>

          {message ? <div className="alert">{message}</div> : null}
          <input type="hidden" name="mfaToken" value={mfaToken} />

          <div className="field">
            <label htmlFor="code">Code</label>
            <input
              id="code"
              name="code"
              type="text"
              autoComplete="one-time-code"
              inputMode="text"
              maxLength={14}
              autoFocus
              required
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={mfaPending}>
            {mfaPending ? 'Checking...' : 'Log in'}
          </button>

          <p className="form-footer">
            <Link href="/login">Start again</Link>
          </p>
        </form>

        <LostPhoneForm mfaToken={mfaToken} />
      </div>
    );
  }

  return (
    <div className="form-wrap">
      <form className="form-card" action={formAction}>
        <h1>Welcome back</h1>
        <p className="sub">Log in to your Via Nostra account.</p>

        {message ? <div className="alert">{message}</div> : null}

        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={state?.values?.email ?? ''}
            required
          />
          {state?.fieldErrors?.email ? (
            <p className="field-error">{state.fieldErrors.email}</p>
          ) : null}
        </div>

        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />
          <p className="hint">
            <Link href="/forgot-password">Forgot your password?</Link>
          </p>
        </div>

        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Logging in...' : 'Log in'}
        </button>

        <p className="form-footer">
          New here? <Link href="/register">Create an account</Link>
        </p>
      </form>
    </div>
  );
}

// File: frontend/app/login/page.tsx
// END OF FILE