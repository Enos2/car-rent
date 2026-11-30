// Project: Via Nostra
// File: frontend/app/reset-password/page.tsx
// Purpose: The page the reset link in the email opens. It reads the one-time token from
//          the address and shows the new-password form.

import type { Metadata } from 'next';
import Link from 'next/link';
import ResetPasswordForm from '@/components/ResetPasswordForm';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';

export const metadata: Metadata = { title: 'Reset your password' };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = await searchParams;
  const token = firstParam(query.token);

  return (
    <div className="form-wrap">
      {token ? (
        <ResetPasswordForm token={token} />
      ) : (
        <div className="form-card">
          <h1>This link is not complete</h1>
          <p className="sub">Open the link from the email we sent you, or ask for a new one.</p>
          <Link href="/forgot-password" className="btn btn-primary" style={{ width: '100%', textAlign: 'center' }}>
            Ask for a new link
          </Link>
        </div>
      )}
    </div>
  );
}

// File: frontend/app/reset-password/page.tsx
// END OF FILE