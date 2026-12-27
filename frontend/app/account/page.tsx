// Project: Via Nostra
// File: frontend/app/account/page.tsx
// Purpose: The logged-in person's account page: their details, roles and verification
//          status, a reminder to confirm their email, a reminder for staff to turn on
//          two-factor login, and links to verify, to the owner dashboard, to the staff
//          console, to their saved cars, to the settings, to their support messages and to
//          the security page.

import type { Metadata } from 'next';
import Link from 'next/link';
import { resendVerificationAction } from '@/app/auth-actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import type { AccountProfile } from '@/lib/account';
import { ROLE_LABELS, VERIFICATION_STATUS, firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'My account' };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireUser();
  const query = await searchParams;
  const profile = await apiRequest<{ profile: AccountProfile }>('/account/profile', { token });
  const emailConfirmed = profile.ok ? profile.data.profile.emailVerified : true;

  const verification = VERIFICATION_STATUS[user.verificationStatus];
  const isOwner = user.roles.includes('owner');
  const isStaff = user.permissions.length > 0;

  return (
    <div className="container account">
      <h1>Hello, {user.fullName}</h1>
      <p className="section-intro">This is your Via Nostra account.</p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {user.mfaSetupRequired ? (
        <div className="callout">
          <strong>Turn on two-factor login.</strong> Staff accounts must use it before they can open the
          staff tools. <Link href="/account/security">Set it up</Link>
        </div>
      ) : null}

      {!emailConfirmed ? (
        <div className="callout">
          <strong>Confirm your email.</strong> We sent a link to {user.email}. You need it before you can
          upload identity documents.
          <form action={resendVerificationAction} style={{ marginTop: 8 }}>
            <button type="submit" className="btn btn-ghost btn-small">
              Send me a new link
            </button>
          </form>
        </div>
      ) : null}

      {user.verificationStatus !== 'verified' ? (
        <div className="callout">
          {user.verificationStatus === 'pending'
            ? 'Your documents are being reviewed.'
            : 'Verify your identity to rent or list cars.'}{' '}
          <Link href="/verify">Open verification</Link>
        </div>
      ) : null}

      <div className="card">
        <span className={verification.badge}>{verification.label}</span>
        <dl className="details">
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Account type</dt>
          <dd>{user.accountType === 'company' ? 'Company' : 'Individual'}</dd>
          {user.companyName ? (
            <>
              <dt>Company</dt>
              <dd>{user.companyName}</dd>
            </>
          ) : null}
          <dt>Roles</dt>
          <dd>
            <span className="chips">
              {user.roles.map((role) => (
                <span className="badge" key={role}>
                  {ROLE_LABELS[role] ?? role}
                </span>
              ))}
            </span>
          </dd>
          <dt>Two-factor login</dt>
          <dd>{user.mfaEnabled ? 'On' : 'Off'}</dd>
          <dt>Member since</dt>
          <dd>{new Date(user.createdAt).toLocaleDateString('en-GB')}</dd>
        </dl>
      </div>

      <div className="actions">
        <Link href="/favourites" className="btn btn-ghost">
          Saved cars
        </Link>
        <Link href="/account/settings" className="btn btn-ghost">
          Settings
        </Link>
        <Link href="/account/security" className="btn btn-ghost">
          Security
        </Link>
        <Link href="/verify" className="btn btn-ghost">
          Verification
        </Link>
        {user.roles.includes('renter') ? (
          <Link href="/bookings" className="btn btn-ghost">
            My bookings
          </Link>
        ) : null}
        <Link href="/account/support" className="btn btn-ghost">
          My messages
        </Link>
        {isOwner ? (
          <Link href="/owner" className="btn btn-ghost">
            Owner dashboard
          </Link>
        ) : null}
        {isStaff ? (
          <Link href="/admin" className="btn btn-ghost">
            Staff console
          </Link>
        ) : null}
      </div>
    </div>
  );
}

// File: frontend/app/account/page.tsx
// END OF FILE