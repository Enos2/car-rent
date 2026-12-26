// Project: Via Nostra
// File: frontend/app/admin/support/page.tsx
// Purpose: The staff list of support messages, oldest first: the ones waiting for an
//          answer, and the ones already resolved.

import type { Metadata } from 'next';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import StatusTabs from '@/components/StatusTabs';
import { apiRequest } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { requireStaff } from '@/lib/session';
import { replySupportAction, resolveSupportAction } from './actions';

export const metadata: Metadata = { title: 'Support messages' };

type Message = { id: string; name: string; email: string; subject: string; message: string; reply: string | null; createdAt: string };

const TABS = [
  { value: 'open', label: 'Waiting for an answer' },
  { value: 'resolved', label: 'Resolved' },
];

export default async function AdminSupportPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string; status?: string }>;
}) {
  const { notice, error, status } = await searchParams;
  const current = status === 'resolved' ? 'resolved' : 'open';
  const { token } = await requireStaff();
  const result = await apiRequest<{ items: Message[] }>(`/admin/support?status=${current}&limit=100`, { token });

  return (
    <>
      <h2>Support messages</h2>
      <StatusTabs tabs={TABS} current={current} basePath="/admin/support" />
      <Flash notice={notice} error={error ?? (result.ok ? undefined : result.error.message)} />
      {result.ok && result.data.items.length === 0 ? <p className="hint">No messages here.</p> : null}
      {result.ok
        ? result.data.items.map((item) => (
            <form key={item.id} action={resolveSupportAction} className="form-panel">
              <h3>{item.subject}</h3>
              <p className="hint">
                {item.name} (<a href={`mailto:${item.email}?subject=${encodeURIComponent(`Re: ${item.subject}`)}`}>{item.email}</a>),{' '}
                {formatDateTime(item.createdAt)}
              </p>
              <p style={{ whiteSpace: 'pre-wrap' }}>{item.message}</p>
              <input type="hidden" name="id" value={item.id} />
              {current === 'open' ? (
                <>
                  <Field label="Your answer" name="reply" rows={4} maxLength={3000} />
                  <div className="actions">
                    <button type="submit" className="btn btn-small" formAction={replySupportAction}>
                      Send answer
                    </button>
                    <button type="submit" className="btn btn-ghost btn-small">
                      Resolve without answering
                    </button>
                  </div>
                </>
              ) : item.reply ? (
                <p className="callout" style={{ whiteSpace: 'pre-wrap' }}>
                  {item.reply}
                </p>
              ) : null}
            </form>
          ))
        : null}
    </>
  );
}

// File: frontend/app/admin/support/page.tsx
// END OF FILE