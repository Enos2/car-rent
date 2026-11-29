// Project: Via Nostra
// File: frontend/components/DisputeThread.tsx
// Purpose: Shows one dispute: the booking it is about, what was claimed, the photo
//          evidence, the decision if there is one, the conversation, and the forms to
//          reply or add photos. The same view is used by renters, owners and staff.

import {
  postDisputeMessageAction,
  uploadDisputeEvidenceAction,
  withdrawDisputeAction,
} from '@/app/disputes/actions';
import {
  DISPUTE_CATEGORY_LABELS,
  DISPUTE_OUTCOME_LABELS,
  DISPUTE_STATUS,
} from '@/lib/engage';
import type { DisputeDetail } from '@/lib/engage';
import { BOOKING_STATUS, formatDate, formatDateTime } from '@/lib/format';
import type { BookingStatus } from '@/lib/types';

function authorLabel(
  message: DisputeDetail['messages'][number],
  data: DisputeDetail,
): string {
  if (message.mine) {
    return 'You';
  }
  if (message.authorRole === 'staff') {
    return 'Via Nostra support';
  }
  if (message.authorRole === 'renter') {
    return data.parties.renterName ? `Renter (${data.parties.renterName})` : 'The renter';
  }
  return data.parties.ownerName ? `Owner (${data.parties.ownerName})` : 'The owner';
}

export default function DisputeThread({ data, back }: { data: DisputeDetail; back: string }) {
  const { dispute, booking, parties, messages, attachments, viewerRole } = data;
  const status = DISPUTE_STATUS[dispute.status] ?? { label: dispute.status, badge: 'badge' };
  const bookingStatus = BOOKING_STATUS[booking.status as BookingStatus];
  const open = dispute.status === 'open';
  const images = attachments.filter((attachment) => attachment.mimeType.startsWith('image/'));
  const openedBy = dispute.openedByMe
    ? 'You'
    : dispute.openedByRole === 'renter'
      ? 'The renter'
      : 'The owner';

  return (
    <div className="stack">
      <div className="form-panel">
        <div className="section-head">
          <h2 style={{ margin: 0 }}>
            {booking.carMake} {booking.carModel} ({booking.plateNumber})
          </h2>
          <span className={status.badge}>{status.label}</span>
        </div>
        <dl className="kv">
          <dt>Problem</dt>
          <dd>{DISPUTE_CATEGORY_LABELS[dispute.category] ?? dispute.category}</dd>
          <dt>Opened by</dt>
          <dd>
            {openedBy} on {formatDateTime(dispute.createdAt)}
          </dd>
          <dt>Rental</dt>
          <dd>
            {formatDate(booking.startDate)} to {formatDate(booking.endDate)}
            {bookingStatus ? ` (${bookingStatus.label})` : ''}
          </dd>
          <dt>{viewerRole === 'staff' ? 'People' : 'With'}</dt>
          <dd>
            {viewerRole === 'staff'
              ? `Renter: ${parties.renterName} \u00b7 Owner: ${parties.ownerName}`
              : parties.otherPartyName}
          </dd>
        </dl>
        <h3 style={{ marginBottom: 6 }}>What happened</h3>
        <p className="claim">{dispute.description}</p>
      </div>

      {dispute.status === 'resolved' ? (
        <div className="outcome-box">
          <strong>Decision: {DISPUTE_OUTCOME_LABELS[dispute.outcome ?? ''] ?? 'Resolved'}</strong>
          <p>{dispute.resolution}</p>
          <p className="hint">
            {dispute.resolvedAt ? `Closed on ${formatDateTime(dispute.resolvedAt)}. ` : ''}
            Any money owed is handled separately by the Via Nostra team.
          </p>
        </div>
      ) : null}
      {dispute.status === 'withdrawn' ? <div className="callout">This dispute was withdrawn.</div> : null}

      {images.length > 0 ? (
        <div className="form-panel">
          <h3>Photo evidence</h3>
          <div className="photo-grid">
            {images.map((attachment) => (
              <a
                className="photo-tile"
                key={attachment.id}
                href={`/disputes/${dispute.id}/files/${attachment.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  src={`/disputes/${dispute.id}/files/${attachment.id}`}
                  alt={`Evidence from the ${attachment.uploaderRole}`}
                  loading="lazy"
                />
              </a>
            ))}
          </div>
        </div>
      ) : null}

      <div className="form-panel">
        <h3>Conversation</h3>
        {messages.length === 0 ? (
          <p className="hint">No messages yet.</p>
        ) : (
          <div className="thread">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`bubble${message.mine ? ' mine' : ''}${message.authorRole === 'staff' && !message.mine ? ' staff' : ''}`}
              >
                <p className="who">{authorLabel(message, data)}</p>
                <p className="text">{message.body}</p>
                <p className="when">{formatDateTime(message.createdAt)}</p>
              </div>
            ))}
          </div>
        )}

        {open ? (
          <form action={postDisputeMessageAction} className="stack">
            <input type="hidden" name="disputeId" value={dispute.id} />
            <input type="hidden" name="back" value={back} />
            <div className="field">
              <label htmlFor="dispute-body">Write a message</label>
              <textarea id="dispute-body" name="body" rows={3} maxLength={2000} required />
            </div>
            <div>
              <button type="submit" className="btn btn-primary btn-small">
                Send message
              </button>
            </div>
          </form>
        ) : null}
      </div>

      {open ? (
        <div className="form-panel">
          <h3>Add photos</h3>
          <p className="hint">JPG or PNG, up to 5 MB each, up to 10 photos in total.</p>
          <form action={uploadDisputeEvidenceAction} className="inline-form">
            <input type="hidden" name="disputeId" value={dispute.id} />
            <input type="hidden" name="back" value={back} />
            <input type="file" name="files" accept="image/jpeg,image/png" multiple required />
            <button type="submit" className="btn btn-ghost btn-small">
              Upload
            </button>
          </form>
        </div>
      ) : null}

      {open && dispute.openedByMe && viewerRole !== 'staff' ? (
        <form action={withdrawDisputeAction}>
          <input type="hidden" name="disputeId" value={dispute.id} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className="btn btn-danger btn-small">
            Withdraw this dispute
          </button>
        </form>
      ) : null}
    </div>
  );
}

// File: frontend/components/DisputeThread.tsx
// END OF FILE