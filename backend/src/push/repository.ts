// Project: Via Nostra
// File: backend/src/push/repository.ts
// Purpose: The database work for push addresses: save one for a phone (moving it to the
//          new person if the phone changed hands, and keeping at most 10 per person),
//          remove one, list the addresses of an active person, and delete dead ones.

import { pool } from '../db.js';

export const MAX_PUSH_TOKENS_PER_USER = 10;

export async function registerPushToken(
  userId: string,
  sessionId: string | null,
  token: string,
  platform: 'ios' | 'android',
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO push_tokens (user_id, session_id, token, platform)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (token) DO UPDATE
       SET user_id = EXCLUDED.user_id, session_id = EXCLUDED.session_id,
           platform = EXCLUDED.platform, last_seen_at = now()`,
      [userId, sessionId, token, platform],
    );
    await client.query(
      `DELETE FROM push_tokens
       WHERE user_id = $1 AND id NOT IN (
         SELECT id FROM push_tokens WHERE user_id = $1
         ORDER BY last_seen_at DESC LIMIT $2)`,
      [userId, MAX_PUSH_TOKENS_PER_USER],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function removePushToken(userId: string, token: string): Promise<void> {
  await pool.query(`DELETE FROM push_tokens WHERE user_id = $1 AND token = $2`, [userId, token]);
}

// Only active accounts have addresses worth sending to.
export async function listPushTokens(userId: string): Promise<string[]> {
  const result = await pool.query<{ token: string }>(
    `SELECT t.token FROM push_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.user_id = $1 AND u.is_active = true AND u.deleted_at IS NULL`,
    [userId],
  );
  return result.rows.map((row) => row.token);
}

export async function deletePushTokens(tokens: readonly string[]): Promise<void> {
  if (tokens.length === 0) {
    return;
  }
  await pool.query(`DELETE FROM push_tokens WHERE token = ANY($1::text[])`, [[...tokens]]);
}

// File: backend/src/push/repository.ts
// END OF FILE