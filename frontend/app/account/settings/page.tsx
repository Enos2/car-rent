// Project: Via Nostra
// File: frontend/app/account/settings/page.tsx
// Purpose: The account settings page: edit your details, confirm your email, change
//          your password, log out of every device, download your data, and delete
//          your account.

import type { Metadata } from 'next';
import Link from 'next/link';
import { resendVerificationAction } from '@/app/auth-actions';
import {
  changePasswordAction,
  deleteAccountAction,
  logoutEverywhereAction,
  updateProfileAction,
} from '@/app/account/settings/actions';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import type { AccountProfile } from '@/lib/account';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Account settings' };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;
  const result = await apiRequest<{ profile: AccountProfile }>('/account/profile', { token });

  if (!result.ok) {
    return (
      <div className="container page">
        <div className="alert">{result.error.message}</div>
      </div>
    );
  }
  const profile = result.data.profile;

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href="/account">&larr; My account</Link>
      </p>
      <h1>Account settings</h1>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <form action={updateProfileAction} className="form-panel">
        <h2>Your details</h2>
        <p>
          <strong>{profile.email}</strong>{' '}
          {profile.emailVerified ? (
            <span className="badge badge-ok">Email confirmed</span>
          ) : (
            <span className="badge badge-warn">Email not confirmed</span>
          )}
        </p>
        <div className="form-grid">
          <Field label="Full name" name="fullName" defaultValue={profile.fullName} required maxLength={255} />
          <Field
            label="Phone number"
            name="phone"
            type="tel"
            defaultValue={profile.phone ?? ''}
            maxLength={22}
            placeholder="+254 700 000 000"
            hint="Optional. Only our team can see it."
          />
        </div>
        <button type="submit" className="btn btn-primary">
          Save details
        </button>
      </form>

      {!profile.emailVerified ? (
        <form action={resendVerificationAction} className="form-panel">
          <h2>Confirm your email</h2>
          <p className="hint">
            You must confirm your email before you can upload identity documents. We sent a link when
            you signed up.
          </p>
          <button type="submit" className="btn btn-ghost">
            Send me a new link
          </button>
        </form>
      ) : null}

      <form action={changePasswordAction} className="form-panel">
        <h2>Change your password</h2>
        <p className="hint">Every other device will be logged out.</p>
        <div className="form-grid">
          <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
          <div />
          <Field
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={64}
            hint="8 to 64 characters, with a letter and a number."
          />
          <Field label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" required />
        </div>
        <button type="submit" className="btn btn-primary">
          Change password
        </button>
      </form>

      <form action={logoutEverywhereAction} className="form-panel">
        <h2>Log out everywhere</h2>
        <p className="hint">
          Ends your login on every phone and computer, including this one. Use it if you think someone
          else got into your account.
        </p>
        <button type="submit" className="btn btn-ghost">
          Log out of all devices
        </button>
      </form>

      <div className="form-panel">
        <h2>Your data</h2>
        <p className="hint">
          Download a copy of what we hold about you: your details, cars, bookings, reviews, payouts,
          disputes and messages. It does not include passwords or other people&apos;s private details.
        </p>
        <a href="/account/export" className="btn btn-ghost">
          Download my data
        </a>
      </div>

      {profile.isStaff ? (
        <div className="callout">
          Staff accounts cannot be deleted here. Ask a super admin to remove your staff rank first.
        </div>
      ) : (
        <details className="form-panel">
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Delete my account</summary>
          <form action={deleteAccountAction} style={{ marginTop: 16 }}>
            <p className="hint">
              This erases your personal details and identity documents and cannot be undone. You cannot
              delete your account while you have unfinished bookings, an open dispute, cars on Via
              Nostra, or earnings still to withdraw. We must keep records of past bookings and payments
              without your name.
            </p>
            <div className="form-grid">
              <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
              <Field label="Type DELETE to confirm" name="confirm" required maxLength={6} />
            </div>
            <button type="submit" className="btn btn-danger">
              Delete my account for good
            </button>
          </form>
        </details>
      )}
    </div>
  );
}

// File: frontend/app/account/settings/page.tsx
// END OF FILE