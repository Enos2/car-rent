// Project: Via Nostra
// File: frontend/app/account/sessions/page.tsx
// Purpose: Shows the phones where the person is logged in to the Via Nostra app, when
//          each was last used, and a button to log any of them out, for example a lost
//          phone. The website's own login is not listed here.

import type { Metadata } from 'next';
import Link from 'next/link';
import { endSessionAction } from '@/app/account/sessions/actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Your devices' };

type DeviceItem = {
  id: string;
  deviceName: string;
  platform: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
};

export default async function DevicesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;
  const result = await apiRequest<{ items: DeviceItem[] }>('/account/sessions', { token });

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href="/account/security">&larr; Security</Link>
      </p>
      <h1>Your devices</h1>
      <p className="section-intro">
        These are the phones where you are logged in to the Via Nostra app. If you lost a phone, or you
        do not recognise a device, log it out. Changing your password logs out every device.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No phone is logged in to the app.</p>
        </div>
      ) : (
        <div className="form-panel">
          {result.data.items.map((device) => (
            <div className="doc-row" key={device.id}>
              <div>
                <strong>{device.deviceName}</strong>{' '}
                {device.current ? <span className="badge badge-ok">This device</span> : null}
                <p className="hint">
                  {device.platform} &middot; logged in {formatDateTime(device.createdAt)} &middot; last
                  used {formatDateTime(device.lastUsedAt)}
                </p>
              </div>
              <form action={endSessionAction} className="inline-form">
                <input type="hidden" name="id" value={device.id} />
                <button type="submit" className="btn btn-danger btn-small">
                  Log out
                </button>
              </form>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/account/sessions/page.tsx
// END OF FILE