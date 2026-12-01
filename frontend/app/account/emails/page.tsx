// Project: Via Nostra
// File: frontend/app/account/emails/page.tsx
// Purpose: The email settings page: for each kind of notification, the person chooses
//          whether to also get it by email. Security alerts are always on. Emails go
//          only to a confirmed address.

import type { Metadata } from 'next';
import Link from 'next/link';
import { saveEmailPreferencesAction } from '@/app/account/emails/actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import type { AccountProfile } from '@/lib/account';
import type { EmailPreference } from '@/lib/email-prefs';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Email settings' };

export default async function EmailSettingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;
  const [preferences, profile] = await Promise.all([
    apiRequest<{ items: EmailPreference[] }>('/account/email-preferences', { token }),
    apiRequest<{ profile: AccountProfile }>('/account/profile', { token }),
  ]);

  if (!preferences.ok) {
    return (
      <div className="container page">
        <div className="alert">{preferences.error.message}</div>
      </div>
    );
  }
  const items = preferences.data.items;
  const confirmed = profile.ok ? profile.data.profile.emailVerified : true;

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href="/account/settings">&larr; Account settings</Link>
      </p>
      <h1>Email settings</h1>
      <p className="section-intro">
        Everything that happens to your account also appears in your notifications on the site. Choose
        what we should also send to your email.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {!confirmed ? (
        <div className="callout">
          Your email address is not confirmed yet, so we cannot send you emails. Confirm it from your{' '}
          <Link href="/account">account page</Link>.
        </div>
      ) : null}

      <form action={saveEmailPreferencesAction} className="form-panel">
        {items
          .filter((item) => !item.locked)
          .map((item) => (
            <input type="hidden" name="knownKinds" value={item.kind} key={`known-${item.kind}`} />
          ))}

        {items.map((item) => (
          <div className="doc-row" key={item.kind}>
            <div>
              <strong>{item.label}</strong>
              <p className="hint">{item.description}</p>
            </div>
            {item.locked ? (
              <span className="badge badge-ok">Always on</span>
            ) : (
              <label className="choice">
                <input type="checkbox" name={`kind-${item.kind}`} defaultChecked={item.emailEnabled} />
                Email me
              </label>
            )}
          </div>
        ))}

        <div style={{ marginTop: 16 }}>
          <button type="submit" className="btn btn-primary">
            Save settings
          </button>
        </div>
      </form>
    </div>
  );
}

// File: frontend/app/account/emails/page.tsx
// END OF FILE