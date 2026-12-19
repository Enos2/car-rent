// Project: Via Nostra
// File: frontend/app/admin/bookings/[id]/messages/page.tsx
// Purpose: The staff page for reading the conversation between the renter and the owner of
//          a booking, for support staff handling a dispute. Staff cannot write in it.
//          Opening this page is recorded in the audit log.

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { requireStaff } from '@/lib/session';

type Message = { id: string; senderRole: 'renter' | 'owner'; senderName: string; body: string; createdAt: string };

export default async function BookingConversationStaffPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { token } = await requireStaff('support.handle');
  const encoded = encodeURIComponent(id);

  const [booking, chat] = await Promise.all([
    apiRequest<{ booking: { carMake: string; carModel: string; plateNumber: string; renterName: string; ownerName: string } }>(
      `/admin/bookings/${encoded}`,
      { token },
    ),
    apiRequest<{ messages: Message[] }>(`/admin/bookings/${encoded}/messages`, { token }),
  ]);
  if (!booking.ok || !chat.ok) {
    notFound();
  }
  const info = booking.data.booking;

  return (
    <div className="stack" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href={`/admin/bookings/${id}`}>&larr; Back to the booking</Link>
      </p>
      <h2>
        Conversation: {info.carMake} {info.carModel} ({info.plateNumber})
      </h2>
      <div className="callout">
        You are reading a private conversation between {info.renterName} (renter) and {info.ownerName} (owner). Read it
        only to handle a dispute or a report. Opening this page was recorded in the audit log.
      </div>

      {chat.data.messages.length === 0 ? (
        <p className="hint">They have not written to each other.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {chat.data.messages.map((message) => (
            <div
              key={message.id}
              style={{
                alignSelf: message.senderRole === 'renter' ? 'flex-start' : 'flex-end',
                maxWidth: '85%',
                padding: '8px 12px',
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: message.senderRole === 'renter' ? 'var(--surface)' : '#e8f0ff',
              }}
            >
              <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                {message.senderName} <span style={{ fontWeight: 400 }}>({message.senderRole})</span>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.body}</div>
              <div className="hint" style={{ fontSize: '0.75rem' }}>
                {formatDateTime(message.createdAt)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/admin/bookings/[id]/messages/page.tsx
// END OF FILE