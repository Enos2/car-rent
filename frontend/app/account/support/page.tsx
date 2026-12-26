// Project: Via Nostra
// File: frontend/app/account/support/page.tsx
// Purpose: The person's own support messages, newest first, with our answers.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'My messages' };

type Message = {
  id: string;
  subject: string;
  message: string;
  reply: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export default async function MySupportPage() {
  const { token } = await requireUser();
  const result = await apiRequest<{ items: Message[] }>('/account/support', { token });

  return (
    <div className="container page" style={{ maxWidth: 720 }}>
      <p className="hint">
        <Link href="/help">&larr; Help and contact</Link>
      </p>
      <h1>My messages</h1>
      {!result.ok ? (
        <div className="alert">
          {result.error.message}
          {result.status === 403 ? (
            <>
              {' '}
              <Link href="/account">Ask for a new confirmation email</Link>
            </>
          ) : null}
        </div>
      ) : result.data.items.length === 0 ? (
        <p className="hint">You have not sent us a message with this email address.</p>
      ) : (
        result.data.items.map((item) => (
          <div key={item.id} className="form-panel">
            <h2>{item.subject}</h2>
            <p className="hint">
              {formatDateTime(item.createdAt)} &middot; {item.resolvedAt ? 'Closed' : 'Waiting for an answer'}
            </p>
            <p style={{ whiteSpace: 'pre-wrap' }}>{item.message}</p>
            {item.reply ? (
              <div className="callout">
                <strong>Our answer</strong>
                <p style={{ whiteSpace: 'pre-wrap' }}>{item.reply}</p>
              </div>
            ) : null}
          </div>
        ))
      )}
    </div>
  );
}

// File: frontend/app/account/support/page.tsx
// END OF FILE