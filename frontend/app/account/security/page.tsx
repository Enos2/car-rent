// Project: Via Nostra
// File: frontend/app/account/security/page.tsx
// Purpose: The security page of the account: two-factor login and a link to the
//          person's devices.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { requireUser } from '@/lib/session';
import SecurityPanel from './SecurityPanel';

export const metadata: Metadata = { title: 'Security' };

type Status = { enabled: boolean; required: boolean; recoveryCodesLeft: number };

export default async function SecurityPage() {
  const { token } = await requireUser();
  const result = await apiRequest<Status>('/account/mfa', { token });

  return (
    <div className="container page" style={{ maxWidth: 640 }}>
      <p className="hint">
        <Link href="/account">&larr; My account</Link>
      </p>
      <h1>Security</h1>
      {result.ok ? (
        <SecurityPanel
          enabled={result.data.enabled}
          required={result.data.required}
          recoveryCodesLeft={result.data.recoveryCodesLeft}
        />
      ) : (
        <div className="alert">{result.error.message}</div>
      )}
      <p>
        <Link href="/account/sessions">Your devices</Link>
      </p>
    </div>
  );
}

// File: frontend/app/account/security/page.tsx
// END OF FILE