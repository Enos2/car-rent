// Project: Via Nostra
// File: frontend/components/LostPhoneForm.tsx
// Purpose: A fold-out box at the code step of login for people who lost their phone and
//          their recovery codes. They send a short note and a super admin decides
//          whether to reset their two-factor login.

'use client';

import { useActionState } from 'react';
import { requestMfaResetAction } from '@/app/lost-phone-actions';

export default function LostPhoneForm({ mfaToken }: { mfaToken: string }) {
  const [state, action, pending] = useActionState(requestMfaResetAction, undefined);

  return (
    <details className="form-card">
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Lost your phone and your recovery codes?</summary>

      {state?.done ? (
        <div className="notice" style={{ marginTop: 16 }}>
          Your request was sent. A super admin will check with you and reset your two-factor login. We
          also sent you an email. If you did not ask for this, change your password.
        </div>
      ) : (
        <form action={action} style={{ marginTop: 16 }}>
          <p className="hint">
            A super admin must approve a reset, and will check that it is really you. Tell them how to
            reach you.
          </p>
          {state?.message ? <div className="alert">{state.message}</div> : null}
          <input type="hidden" name="mfaToken" value={mfaToken} />
          <div className="field">
            <label htmlFor="lost-note">Note (optional)</label>
            <textarea id="lost-note" name="note" rows={3} maxLength={300} />
          </div>
          <button type="submit" className="btn btn-ghost" disabled={pending}>
            {pending ? 'Sending...' : 'Ask for a reset'}
          </button>
        </form>
      )}
    </details>
  );
}

// File: frontend/components/LostPhoneForm.tsx
// END OF FILE