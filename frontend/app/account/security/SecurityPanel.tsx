// Project: Via Nostra
// File: frontend/app/account/security/SecurityPanel.tsx
// Purpose: The forms for two-factor login: the QR code, the code box, the recovery
//          codes (shown once) and turning it off.

'use client';

import { useActionState } from 'react';
import Field from '@/components/Field';
import { securityAction } from './actions';

type Props = { enabled: boolean; required: boolean; recoveryCodesLeft: number };

export default function SecurityPanel({ enabled, required, recoveryCodesLeft }: Props) {
  const [state, action, pending] = useActionState(securityAction, undefined);

  if (state?.recoveryCodes) {
    return (
      <div className="form-panel">
        <h2>Two-factor login is on</h2>
        <p>
          <strong>Save these recovery codes now. They are shown only once.</strong> Each one lets you log in one
          time if you lose your phone.
        </p>
        <pre>{state.recoveryCodes.join('\n')}</pre>
      </div>
    );
  }

  return (
    <>
      {state?.error ? <div className="alert">{state.error}</div> : null}
      {state?.turnedOff ? <div className="notice">Two-factor login was turned off.</div> : null}

      {enabled ? (
        <div className="form-panel">
          <h2>Two-factor login is on</h2>
          <p className="hint">Recovery codes left: {recoveryCodesLeft}</p>
          {required ? (
            <p className="hint">Staff accounts must keep it on.</p>
          ) : (
            <form action={action}>
              <input type="hidden" name="step" value="disable" />
              <Field label="Password" name="password" type="password" required autoComplete="current-password" />
              <Field label="Code from your app, or a recovery code" name="code" required maxLength={14} />
              <button type="submit" className="btn btn-danger" disabled={pending}>
                Turn off
              </button>
            </form>
          )}
        </div>
      ) : state?.qrDataUrl ? (
        <form action={action} className="form-panel">
          <h2>Scan this with your authenticator app</h2>
          <img src={state.qrDataUrl} alt="QR code for your authenticator app" width={220} height={220} />
          <p className="hint">
            Cannot scan? Type this key into the app: <code>{state.secret}</code>
          </p>
          <input type="hidden" name="step" value="enable" />
          <Field label="6-digit code" name="code" required minLength={6} maxLength={6} autoComplete="one-time-code" />
          <button type="submit" className="btn" disabled={pending}>
            Turn on
          </button>
        </form>
      ) : (
        <form action={action} className="form-panel">
          <h2>Two-factor login is off</h2>
          <p className="hint">
            Add a second step at login with an app such as Google Authenticator or Microsoft Authenticator.
          </p>
          <input type="hidden" name="step" value="setup" />
          <button type="submit" className="btn" disabled={pending}>
            Set it up
          </button>
        </form>
      )}
    </>
  );
}

// File: frontend/app/account/security/SecurityPanel.tsx
// END OF FILE