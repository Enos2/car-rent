// Project: Via Nostra
// File: frontend/app/bookings/[id]/messages/page.tsx
// Purpose: The conversation on a booking, for the renter and the owner: every message
//          with who wrote it and when, a box to write a new one (while the conversation
//          is open), and a reminder to keep payments and agreements on Via Nostra. The
//          page refreshes itself every 10 seconds.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { sendMessageAction } from '@/app/message-actions';
import AutoRefresh from '@/components/AutoRefresh';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Messages' };

type Message = {
  id: string;
  senderRole: 'renter' | 'owner';
  senderName: string;
  body: string;
  createdAt: string;
  mine: boolean;
};

export default async function MessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token, user } = await requireUser();
  const encoded = encodeURIComponent(id);

  const [booking, chat] = await Promise.all([
    apiRequest<{ booking: { carMake: string; carModel: string; startDate: string; endDate: string; renterId: string } }>(
      `/bookings/${encoded}`,
      { token },
    ),
    apiRequest<{ messages: Message[]; canSend: boolean; reason: string | null }>(`/bookings/${encoded}/messages`, { token }),
  ]);
  if (!booking.ok || !chat.ok) {
    const failed = !booking.ok ? booking : chat;
    if (!failed.ok && failed.status === 0) {
      return (
        <div className="container page">
          <div className="alert">{failed.error.message}</div>
        </div>
      );
    }
    notFound();
  }

  const info = booking.data.booking;
  const isRenter = info.renterId === user.id;

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <AutoRefresh everySeconds={10} forMinutes={30} />
      <p className="hint">
        <Link href={isRenter ? `/bookings/${id}` : '/owner/bookings'}>&larr; Back to the booking</Link>
      </p>
      <h1>
        Messages: {info.carMake} {info.carModel}
      </h1>
      <p className="hint">
        {formatDate(info.startDate)} to {formatDate(info.endDate)}
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <div className="callout">
        Keep everything on Via Nostra: payments, changes of plan and agreements. Never pay or send money
        outside the site. Via Nostra staff can read this conversation if there is a dispute.
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '16px 0' }}>
        {chat.data.messages.length === 0 ? (
          <p className="hint">No messages yet. Say hello and agree on the pick-up time.</p>
        ) : (
          chat.data.messages.map((message) => (
            <div
              key={message.id}
              style={{
                alignSelf: message.mine ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                padding: '8px 12px',
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: message.mine ? '#e8f0ff' : 'var(--surface)',
              }}
            >
              <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                {message.mine ? 'You' : message.senderName}{' '}
                <span style={{ fontWeight: 400 }}>({message.senderRole})</span>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.body}</div>
              <div className="hint" style={{ fontSize: '0.75rem' }}>
                {formatDateTime(message.createdAt)}
              </div>
            </div>
          ))
        )}
      </div>

      {chat.data.canSend ? (
        <form action={sendMessageAction} className="form-panel">
          <input type="hidden" name="bookingId" value={id} />
          <div className="field">
            <label htmlFor="body">Your message</label>
            <textarea id="body" name="body" rows={3} maxLength={1000} required />
          </div>
          <button type="submit" className="btn btn-primary">
            Send
          </button>
        </form>
      ) : (
        <div className="callout">{chat.data.reason}</div>
      )}
    </div>
  );
}

// File: frontend/app/bookings/[id]/messages/page.tsx
// END OF FILE