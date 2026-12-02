// Project: Via Nostra
// File: backend/src/mfa/reset.ts
// Purpose: The database work for resetting two-factor login for someone who lost their
//          phone: filing a request, listing requests, and approving or rejecting one. A
//          request lasts 3 days. Approving turns off the person's two-factor login and
//          ends their sessions, all in one step so it cannot be half done.

import { pool } from '../db.js';
import { isUniqueViolation } from '../http.js';
import type { UserRole } from '../users/repository.js';

export const RESET_REQUEST_DAYS = 3;

export type ResetStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export type ResetRequest = {
  id: string;
  userId: string;
  status: ResetStatus;
  note: string | null;
  decisionNote: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  email: string;
  fullName: string;
  roles: UserRole[];
};

const COLUMNS = `
  r.id, r.user_id AS "userId", r.status::text AS status, r.note,
  r.decision_note AS "decisionNote", r.created_at AS "createdAt", r.decided_at AS "decidedAt",
  u.email, u.full_name AS "fullName", u.roles
`;
const FROM = `FROM mfa_reset_requests r JOIN users u ON u.id = r.user_id`;
const CUTOFF = `now() - make_interval(days => ${RESET_REQUEST_DAYS})`;

export async function createResetRequest(
  userId: string,
  note: string | null,
): Promise<'created' | 'already_pending'> {
  await pool.query(
    `UPDATE mfa_reset_requests SET status = 'expired', decided_at = now()
     WHERE user_id = $1 AND status = 'pending' AND created_at <= ${CUTOFF}`,
    [userId],
  );
  try {
    await pool.query(`INSERT INTO mfa_reset_requests (user_id, note) VALUES ($1, $2)`, [userId, note]);
    return 'created';
  } catch (error) {
    if (isUniqueViolation(error)) {
      return 'already_pending';
    }
    throw error;
  }
}

export async function getResetRequest(id: string): Promise<ResetRequest | null> {
  const result = await pool.query<ResetRequest>(`SELECT ${COLUMNS} ${FROM} WHERE r.id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function listResetRequests(
  status: ResetStatus,
  limit: number,
  offset: number,
): Promise<{ items: ResetRequest[]; total: number }> {
  const condition = {
    pending: `r.status = 'pending' AND r.created_at > ${CUTOFF}`,
    expired: `(r.status = 'expired' OR (r.status = 'pending' AND r.created_at <= ${CUTOFF}))`,
    approved: `r.status = 'approved'`,
    rejected: `r.status = 'rejected'`,
  }[status];

  const total = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count ${FROM} WHERE ${condition}`,
  );
  const items = await pool.query<ResetRequest>(
    `SELECT ${COLUMNS} ${FROM} WHERE ${condition}
     ORDER BY r.created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return { items: items.rows, total: total.rows[0]?.count ?? 0 };
}

export async function listSuperAdminIds(excludeUserId: string): Promise<string[]> {
  const result = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE is_active = true AND 'super_admin' = ANY(roles) AND id <> $1`,
    [excludeUserId],
  );
  return result.rows.map((row) => row.id);
}

// Approves a waiting request and turns off the person's two-factor login in one step.
// Returns the person's id, or null when the request is no longer waiting or has expired.
export async function approveReset(id: string, deciderId: string): Promise<string | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const claimed = await client.query<{ userId: string }>(
      `UPDATE mfa_reset_requests
       SET status = 'approved', decided_by = $2, decided_at = now()
       WHERE id = $1 AND status = 'pending' AND created_at > ${CUTOFF}
       RETURNING user_id AS "userId"`,
      [id, deciderId],
    );
    const userId = claimed.rows[0]?.userId;
    if (!userId) {
      await client.query('ROLLBACK');
      return null;
    }
    await client.query(
      `UPDATE users
       SET totp_secret_enc = NULL, totp_enabled_at = NULL, totp_last_step = NULL,
           password_changed_at = $2, updated_at = now()
       WHERE id = $1`,
      [userId, new Date()],
    );
    await client.query(`DELETE FROM mfa_recovery_codes WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM mfa_challenges WHERE user_id = $1`, [userId]);
    await client.query('COMMIT');
    return userId;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function rejectReset(
  id: string,
  deciderId: string,
  reason: string,
): Promise<string | null> {
  const result = await pool.query<{ userId: string }>(
    `UPDATE mfa_reset_requests
     SET status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3
     WHERE id = $1 AND status = 'pending' AND created_at > ${CUTOFF}
     RETURNING user_id AS "userId"`,
    [id, deciderId, reason],
  );
  return result.rows[0]?.userId ?? null;
}

// File: backend/src/mfa/reset.ts
// END OF FILE