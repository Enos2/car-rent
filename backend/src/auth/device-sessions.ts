// Project: Via Nostra
// File: backend/src/auth/device-sessions.ts
// Purpose: The database work for app sessions: create one when a phone logs in, swap a
//          refresh token for a new one (a repeat within a few seconds still works, for
//          a reply lost on a bad connection; an old token used again after that means
//          it was copied, so the whole session ends), check that a session is still
//          alive, list and end sessions, and clear out old ones.

import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { pool } from '../db.js';

export const MAX_SESSIONS_PER_USER = 10;
// A refresh token used again within this many seconds is a lost reply, not a theft.
export const REUSE_GRACE_SECONDS = 10;

export type Device = { name: string; platform: 'ios' | 'android' | 'web' | 'other' };

export type SessionInfo = {
  id: string;
  deviceName: string;
  platform: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
};

export type RefreshOutcome =
  | { ok: true; userId: string; sessionId: string; refreshToken: string }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'reuse'; userId: string };

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fingerprint(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newRefreshToken(): string {
  return `vnr_${randomBytes(48).toString('base64url')}`;
}

export async function createSession(
  userId: string,
  device: Device,
  ip: string | null,
): Promise<{ sessionId: string; refreshToken: string }> {
  const refreshToken = newRefreshToken();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO auth_sessions (user_id, device_name, platform, ip, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5::int))
       RETURNING id`,
      [userId, device.name, device.platform, ip, config.sessionDays],
    );
    const sessionId = inserted.rows[0]?.id;
    if (!sessionId) {
      throw new Error('The session was not saved');
    }
    await client.query(`INSERT INTO refresh_tokens (session_id, token_hash) VALUES ($1, $2)`, [
      sessionId,
      fingerprint(refreshToken),
    ]);
    // Keep only the most recently used devices.
    await client.query(
      `UPDATE auth_sessions SET revoked_at = now(), revoked_reason = 'too_many_devices'
       WHERE user_id = $1 AND revoked_at IS NULL AND id NOT IN (
         SELECT id FROM auth_sessions WHERE user_id = $1 AND revoked_at IS NULL
         ORDER BY last_used_at DESC, created_at DESC LIMIT $2)`,
      [userId, MAX_SESSIONS_PER_USER],
    );
    await client.query('COMMIT');
    return { sessionId, refreshToken };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// Swaps a refresh token for a new one. A token that was already swapped works once more
// within a few seconds (a lost reply), and gives a fresh token. After that, using it
// again means it was copied, so the whole session is ended.
export async function rotateRefreshToken(token: string): Promise<RefreshOutcome> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query<{
      id: string;
      sessionId: string;
      userId: string;
      usedAgo: number | null;
      revoked: boolean;
      expired: boolean;
    }>(
      `SELECT t.id, t.session_id AS "sessionId", s.user_id AS "userId",
              EXTRACT(EPOCH FROM (now() - t.used_at))::float8 AS "usedAgo",
              (s.revoked_at IS NOT NULL) AS revoked,
              (s.expires_at <= now()) AS expired
       FROM refresh_tokens t JOIN auth_sessions s ON s.id = t.session_id
       WHERE t.token_hash = $1
       FOR UPDATE OF t`,
      [fingerprint(token)],
    );
    const row = found.rows[0];
    if (!row || row.revoked || row.expired) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'invalid' };
    }

    if (row.usedAgo !== null && row.usedAgo > REUSE_GRACE_SECONDS) {
      await client.query(
        `UPDATE auth_sessions SET revoked_at = now(), revoked_reason = 'token_reuse'
         WHERE id = $1 AND revoked_at IS NULL`,
        [row.sessionId],
      );
      await client.query('COMMIT');
      return { ok: false, reason: 'reuse', userId: row.userId };
    }

    const next = newRefreshToken();
    if (row.usedAgo === null) {
      await client.query(`UPDATE refresh_tokens SET used_at = now() WHERE id = $1`, [row.id]);
    }
    await client.query(`INSERT INTO refresh_tokens (session_id, token_hash) VALUES ($1, $2)`, [
      row.sessionId,
      fingerprint(next),
    ]);
    await client.query(
      `UPDATE auth_sessions
       SET last_used_at = now(), expires_at = now() + make_interval(days => $2::int)
       WHERE id = $1`,
      [row.sessionId, config.sessionDays],
    );
    await client.query('COMMIT');
    return { ok: true, userId: row.userId, sessionId: row.sessionId, refreshToken: next };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// True while the session exists, belongs to the person and has not been ended.
export async function checkSession(sessionId: string, userId: string): Promise<boolean> {
  if (!SESSION_ID.test(sessionId)) {
    return false;
  }
  const result = await pool.query<{ stale: boolean }>(
    `SELECT (last_used_at < now() - interval '1 minute') AS stale
     FROM auth_sessions
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
    [sessionId, userId],
  );
  const row = result.rows[0];
  if (!row) {
    return false;
  }
  if (row.stale) {
    await pool.query(`UPDATE auth_sessions SET last_used_at = now() WHERE id = $1`, [sessionId]);
  }
  return true;
}

export async function listSessions(userId: string): Promise<SessionInfo[]> {
  const result = await pool.query<SessionInfo>(
    `SELECT id, device_name AS "deviceName", platform, created_at AS "createdAt",
            last_used_at AS "lastUsedAt", expires_at AS "expiresAt"
     FROM auth_sessions
     WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
     ORDER BY last_used_at DESC`,
    [userId],
  );
  return result.rows;
}

export async function revokeSession(
  userId: string,
  sessionId: string,
  reason: string,
): Promise<boolean> {
  if (!SESSION_ID.test(sessionId)) {
    return false;
  }
  const result = await pool.query(
    `UPDATE auth_sessions SET revoked_at = now(), revoked_reason = $3
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [sessionId, userId, reason],
  );
  return (result.rowCount ?? 0) > 0;
}

// Removes sessions (and their tokens) that ended more than 30 days ago.
export async function purgeOldSessions(): Promise<number> {
  const result = await pool.query(
    `DELETE FROM auth_sessions
     WHERE revoked_at < now() - interval '30 days' OR expires_at < now() - interval '30 days'`,
  );
  return result.rowCount ?? 0;
}

// File: backend/src/auth/device-sessions.ts
// END OF FILE