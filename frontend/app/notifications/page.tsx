// Project: Via Nostra
// File: frontend/app/notifications/page.tsx
// Purpose: The notifications page: everything that happened that the person should
//          know about, newest first. Unread ones are highlighted. Opening one marks
//          it as read and goes to the page it is about. A link leads to the email
//          settings.

import type { Metadata } from 'next';
import Link from 'next/link';
import { markAllReadAction, openNotificationAction } from '@/app/notifications/actions';
import Pager from '@/components/Pager';
import { apiRequest } from '@/lib/api';
import type { NotificationListResponse } from '@/lib/engage';
import { firstParam, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { PAGE_SIZE, offsetFor, pageFrom } from '@/lib/paging';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Notifications' };

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token } = await requireUser();
  const query = await searchParams;
  const page = pageFrom(firstParam(query.page));

  const result = await apiRequest<NotificationListResponse>(
    `/notifications?limit=${PAGE_SIZE}&offset=${offsetFor(page)}`,
    { token },
  );

  return (
    <div className="container page" style={{ maxWidth: 820 }}>
      <div className="section-head">
        <h1>Notifications</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/account/emails" className="btn btn-ghost btn-small">
            Email settings
          </Link>
          {result.ok && result.data.unreadCount > 0 ? (
            <form action={markAllReadAction}>
              <button type="submit" className="btn btn-ghost btn-small">
                Mark all as read ({result.data.unreadCount})
              </button>
            </form>
          ) : null}
        </div>
      </div>

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>Nothing yet. We will tell you here when something happens with your bookings, cars and account.</p>
        </div>
      ) : (
        <div className="notif-list">
          {result.data.items.map((item) => (
            <form action={openNotificationAction} className="notif-form" key={item.id}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="link" value={item.link ?? ''} />
              <button type="submit" className={item.readAt ? 'notif' : 'notif unread'}>
                <span className="notif-title">{item.title}</span>
                <span className="notif-body">{item.body}</span>
                <span className="notif-time">{formatDateTime(item.createdAt)}</span>
              </button>
            </form>
          ))}
        </div>
      )}

      {result.ok ? (
        <Pager
          basePath="/notifications"
          params={{}}
          page={page}
          pageSize={PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/notifications/page.tsx
// END OF FILE