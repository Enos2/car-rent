// Project: Via Nostra
// File: backend/src/accounts/tokens.ts
// Purpose: One-time tokens for the links in emails (confirm your email, reset your
//          password). Only a fingerprint of each token is stored, a token works once,
//          it expires, and asking for a new one cancels the older ones.

import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db.js';

export type TokenKind = 'email_verify' | 'password_reset';

const LIFETIME_MINUTES: Record<TokenKind, number> = {
  email_verify: 60 * 24 * 3,
  password_reset: 60,
};

function fingerprint(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Creates a token for the person and returns it. Only this call ever sees the token itself.
export async function issueToken(userId: string, kind: TokenKind): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE account_tokens SET used_at = now()
       WHERE user_id = $1 AND kind = $2 AND used_at IS NULL`,
      [userId, kind],
    );
    await client.query(
      `INSERT INTO account_tokens (user_id, kind, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4::int))`,
      [userId, kind, fingerprint(token), LIFETIME_MINUTES[kind]],
    );
    await client.query('COMMIT');
    return token;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Uses up a token. Returns the person's id when the token was valid, otherwise null.
export async function consumeToken(token: string, kind: TokenKind): Promise<string | null> {
  const result = await pool.query<{ userId: string }>(
    `UPDATE account_tokens SET used_at = now()
     WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > now()
     RETURNING user_id AS "userId"`,
    [fingerprint(token), kind],
  );
  return result.rows[0]?.userId ?? null;
}

// File: backend/src/accounts/tokens.ts
// END OF FILE