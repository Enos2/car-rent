// Project: Via Nostra
// File: frontend/app/verify-email/page.tsx
// Purpose: The page the confirmation link in the email opens. The person presses a
//          button to confirm (so email scanners that open links cannot confirm by
//          accident), and then sees the result.

import type { Metadata } from 'next';
import Link from 'next/link';
import { verifyEmailAction } from '@/app/auth-actions';
import Flash from '@/components/Flash';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';

export const metadata: Metadata = { title: 'Confirm your email' };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = await searchParams;
  const token = firstParam(query.token);
  const notice = firstParam(query.notice);
  const error = firstParam(query.error);

  return (
    <div className="form-wrap">
      <div className="form-card">
        <h1>Confirm your email</h1>
        <Flash notice={notice} error={error} />

        {notice ? (
          <Link href="/account" className="btn btn-primary" style={{ width: '100%', textAlign: 'center' }}>
            Go to my account
          </Link>
        ) : token ? (
          <form action={verifyEmailAction}>
            <p className="sub">Press the button to confirm that this email address is yours.</p>
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="btn btn-primary">
              Confirm my email
            </button>
          </form>
        ) : (
          <>
            <p className="sub">
              This link is not complete. Open the link from the email we sent you, or ask for a new
              one on your account page.
            </p>
            <Link href="/account" className="btn btn-ghost" style={{ width: '100%', textAlign: 'center' }}>
              My account
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

// File: frontend/app/verify-email/page.tsx
// END OF FILE