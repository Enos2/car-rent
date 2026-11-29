// Project: Via Nostra
// File: backend/src/disputes/repository.ts
// Purpose: Database work for disputes: finding which bookings a person can open a
//          dispute on, opening one, listing them, the messages and photo evidence in
//          a dispute, withdrawing, and the support team's resolution.

import { pool } from '../db.js';
import { isUniqueViolation } from '../http.js';

export const DISPUTE_WINDOW_DAYS = 14;
export const MAX_ATTACHMENTS = 10;

export type DisputeCategory =
  | 'car_damage'
  | 'car_condition'
  | 'no_show_or_late'
  | 'extra_charges'
  | 'safety'
  | 'other';
export type DisputeStatus = 'open' | 'resolved' | 'withdrawn';
export type DisputeOutcome = 'in_favour_of_opener' | 'in_favour_of_other_party' | 'no_fault';
export type PartyRole = 'renter' | 'owner' | 'staff';

export type DisputeContext = {
  id: string;
  bookingId: string;
  openedBy: string;
  category: DisputeCategory;
  description: string;
  status: DisputeStatus;
  outcome: DisputeOutcome | null;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  renterId: string;
  ownerId: string;
  carId: string;
  bookingStatus: string;
  startDate: string;
  endDate: string;
  carMake: string;
  carModel: string;
  plateNumber: string;
  renterName: string;
  ownerName: string;
};

export type DisputeListItem = DisputeContext & { messageCount: number };

export type DisputeMessage = {
  id: string;
  disputeId: string;
  authorId: string;
  authorRole: PartyRole;
  body: string;
  createdAt: Date;
};

export type DisputeAttachment = {
  id: string;
  disputeId: string;
  uploaderRole: PartyRole;
  mimeType: string;
  sizeBytes: number;
  createdAt: Date;
};

export type EligibleBooking = {
  bookingId: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  status: string;
  myRole: 'renter' | 'owner';
};

const CONTEXT_COLUMNS = `
  d.id, d.booking_id AS "bookingId", d.opened_by AS "openedBy", d.category, d.description,
  d.status, d.outcome, d.resolution, d.resolved_by AS "resolvedBy", d.resolved_at AS "resolvedAt",
  d.created_at AS "createdAt", d.updated_at AS "updatedAt",
  b.renter_id AS "renterId", b.owner_id AS "ownerId", b.car_id AS "carId",
  b.status AS "bookingStatus",
  to_char(b.start_date, 'YYYY-MM-DD') AS "startDate",
  to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
  c.make AS "carMake", c.model AS "carModel", c.plate_number AS "plateNumber",
  ru.full_name AS "renterName", COALESCE(ou.company_name, ou.full_name) AS "ownerName"
`;

const CONTEXT_FROM = `
  FROM disputes d
  JOIN bookings b ON b.id = d.booking_id
  JOIN cars c ON c.id = b.car_id
  JOIN users ru ON ru.id = b.renter_id
  JOIN users ou ON ou.id = b.owner_id
`;

export async function getDisputeContext(id: string): Promise<DisputeContext | null> {
  const result = await pool.query<DisputeContext>(
    `SELECT ${CONTEXT_COLUMNS} ${CONTEXT_FROM} WHERE d.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listEligibleBookings(userId: string): Promise<EligibleBooking[]> {
  const result = await pool.query<EligibleBooking>(
    `SELECT b.id AS "bookingId", c.make AS "carMake", c.model AS "carModel",
            to_char(b.start_date, 'YYYY-MM-DD') AS "startDate",
            to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
            b.status,
            CASE WHEN b.renter_id = $1 THEN 'renter' ELSE 'owner' END AS "myRole"
     FROM bookings b JOIN cars c ON c.id = b.car_id
     WHERE (b.renter_id = $1 OR b.owner_id = $1)
       AND (b.status IN ('handed_over', 'in_progress')
            OR (b.status = 'completed' AND b.returned_at > now() - make_interval(days => $2::int)))
       AND NOT EXISTS (SELECT 1 FROM disputes d WHERE d.booking_id = b.id AND d.status = 'open')
     ORDER BY b.created_at DESC LIMIT 50`,
    [userId, DISPUTE_WINDOW_DAYS],
  );
  return result.rows;
}

export type CreateDisputeOutcome =
  | { ok: true; dispute: DisputeContext }
  | { ok: false; reason: 'not_found' | 'not_eligible' | 'duplicate' };

export async function createDispute(input: {
  bookingId: string;
  openedBy: string;
  category: DisputeCategory;
  description: string;
}): Promise<CreateDisputeOutcome> {
  const found = await pool.query<{
    renterId: string;
    ownerId: string;
    status: string;
    returnedAt: Date | null;
  }>(
    `SELECT renter_id AS "renterId", owner_id AS "ownerId", status, returned_at AS "returnedAt"
     FROM bookings WHERE id = $1`,
    [input.bookingId],
  );
  const booking = found.rows[0];
  if (!booking || (booking.renterId !== input.openedBy && booking.ownerId !== input.openedBy)) {
    return { ok: false, reason: 'not_found' };
  }
  const active = booking.status === 'handed_over' || booking.status === 'in_progress';
  const recent =
    booking.status === 'completed' &&
    booking.returnedAt !== null &&
    Date.now() - booking.returnedAt.getTime() <= DISPUTE_WINDOW_DAYS * 86_400_000;
  if (!active && !recent) {
    return { ok: false, reason: 'not_eligible' };
  }

  try {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO disputes (booking_id, opened_by, category, description)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.bookingId, input.openedBy, input.category, input.description],
    );
    const id = inserted.rows[0]?.id;
    const dispute = id ? await getDisputeContext(id) : null;
    if (!dispute) {
      throw new Error('The dispute was not saved');
    }
    return { ok: true, dispute };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, reason: 'duplicate' };
    }
    throw error;
  }
}

export async function listDisputes(filters: {
  userId?: string;
  status?: DisputeStatus;
  limit: number;
  offset: number;
}): Promise<{ items: DisputeListItem[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (filters.userId) {
    params.push(filters.userId);
    conditions.push(`(b.renter_id = $${params.length} OR b.owner_id = $${params.length})`);
  }
  if (filters.status) {
    params.push(filters.status);
    conditions.push(`d.status = $${params.length}`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const total = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count ${CONTEXT_FROM} ${where}`,
    params,
  );
  params.push(filters.limit, filters.offset);
  const items = await pool.query<DisputeListItem>(
    `SELECT ${CONTEXT_COLUMNS},
            (SELECT count(*)::int FROM dispute_messages m WHERE m.dispute_id = d.id) AS "messageCount"
     ${CONTEXT_FROM} ${where}
     ORDER BY d.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return { items: items.rows, total: total.rows[0]?.count ?? 0 };
}

export async function listMessages(disputeId: string): Promise<DisputeMessage[]> {
  const result = await pool.query<DisputeMessage>(
    `SELECT id, dispute_id AS "disputeId", author_id AS "authorId", author_role AS "authorRole",
            body, created_at AS "createdAt"
     FROM dispute_messages WHERE dispute_id = $1 ORDER BY created_at, id`,
    [disputeId],
  );
  return result.rows;
}

export async function addMessage(input: {
  disputeId: string;
  authorId: string;
  authorRole: PartyRole;
  body: string;
}): Promise<DisputeMessage> {
  const result = await pool.query<DisputeMessage>(
    `INSERT INTO dispute_messages (dispute_id, author_id, author_role, body)
     VALUES ($1, $2, $3, $4)
     RETURNING id, dispute_id AS "disputeId", author_id AS "authorId", author_role AS "authorRole",
               body, created_at AS "createdAt"`,
    [input.disputeId, input.authorId, input.authorRole, input.body],
  );
  const message = result.rows[0];
  if (!message) {
    throw new Error('The message was not saved');
  }
  await pool.query(`UPDATE disputes SET updated_at = now() WHERE id = $1`, [input.disputeId]);
  return message;
}

export async function listAttachments(disputeId: string): Promise<DisputeAttachment[]> {
  const result = await pool.query<DisputeAttachment>(
    `SELECT id, dispute_id AS "disputeId", uploader_role AS "uploaderRole",
            mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"
     FROM dispute_attachments WHERE dispute_id = $1 ORDER BY created_at, id`,
    [disputeId],
  );
  return result.rows;
}

export async function countAttachments(disputeId: string): Promise<number> {
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM dispute_attachments WHERE dispute_id = $1`,
    [disputeId],
  );
  return result.rows[0]?.count ?? 0;
}

export async function addAttachment(input: {
  disputeId: string;
  uploadedBy: string;
  uploaderRole: PartyRole;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}): Promise<DisputeAttachment> {
  const result = await pool.query<DisputeAttachment>(
    `INSERT INTO dispute_attachments
       (dispute_id, uploaded_by, uploader_role, storage_key, mime_type, size_bytes)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, dispute_id AS "disputeId", uploader_role AS "uploaderRole",
               mime_type AS "mimeType", size_bytes AS "sizeBytes", created_at AS "createdAt"`,
    [
      input.disputeId,
      input.uploadedBy,
      input.uploaderRole,
      input.storageKey,
      input.mimeType,
      input.sizeBytes,
    ],
  );
  const attachment = result.rows[0];
  if (!attachment) {
    throw new Error('The attachment was not saved');
  }
  return attachment;
}

export async function getAttachmentFile(
  disputeId: string,
  attachmentId: string,
): Promise<{ storageKey: string; mimeType: string } | null> {
  const result = await pool.query<{ storageKey: string; mimeType: string }>(
    `SELECT storage_key AS "storageKey", mime_type AS "mimeType"
     FROM dispute_attachments WHERE id = $1 AND dispute_id = $2`,
    [attachmentId, disputeId],
  );
  return result.rows[0] ?? null;
}

export async function withdrawDispute(id: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE disputes SET status = 'withdrawn', updated_at = now()
     WHERE id = $1 AND status = 'open'`,
    [id],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function resolveDispute(input: {
  id: string;
  resolverId: string;
  outcome: DisputeOutcome;
  resolution: string;
}): Promise<boolean> {
  const result = await pool.query(
    `UPDATE disputes
     SET status = 'resolved', outcome = $2, resolution = $3, resolved_by = $4,
         resolved_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'open'`,
    [input.id, input.outcome, input.resolution, input.resolverId],
  );
  return (result.rowCount ?? 0) > 0;
}

// File: backend/src/disputes/repository.ts
// END OF FILE