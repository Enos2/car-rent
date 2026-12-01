// Project: Via Nostra
// File: backend/src/mfa/repository.ts
// Purpose: All database work for two-factor login: the secret and whether it is on,
//          turning it on and off, recovery codes, the "already used" step of a code,
//          and the short-lived login challenges.

import { createHash, randomBytes } from 'node:crypto';
import { pool } from '../db.js';

export type MfaState = { enabled: boolean; pending: boolean; recoveryCodesLeft: number };
export type SecretRecord = {
  secretEnc: string | null;
  enabledAt: Date | null;
  lastStep: number | null;
};
export type Challenge = { id: string; userId: string; attempts: number };

const CHALLENGE_MINUTES = 5;
export const MAX_CHALLENGE_ATTEMPTS = 5;

function fingerprint(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function getMfaState(userId: string): Promise<MfaState> {
  const result = await pool.query<MfaState>(
    `SELECT (u.totp_enabled_at IS NOT NULL) AS enabled,
            (u.totp_secret_enc IS NOT NULL AND u.totp_enabled_at IS NULL) AS pending,
            (SELECT count(*)::int FROM mfa_recovery_codes c
             WHERE c.user_id = u.id AND c.used_at IS NULL) AS "recoveryCodesLeft"
     FROM users u WHERE u.id = $1`,
    [userId],
  );
  return result.rows[0] ?? { enabled: false, pending: false, recoveryCodesLeft: 0 };
}

export async function getSecretRecord(userId: string): Promise<SecretRecord> {
  const result = await pool.query<SecretRecord>(
    `SELECT totp_secret_enc AS "secretEnc", totp_enabled_at AS "enabledAt",
            totp_last_step AS "lastStep"
     FROM users WHERE id = $1`,
    [userId],
  );
  return result.rows[0] ?? { secretEnc: null, enabledAt: null, lastStep: null };
}

// Saves a secret that is not active until the person proves they can read codes from it.
export async function savePendingSecret(userId: string, secretEnc: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE users SET totp_secret_enc = $2, totp_last_step = NULL, updated_at = now()
     WHERE id = $1 AND totp_enabled_at IS NULL`,
    [userId, secretEnc],
  );
  return (result.rowCount ?? 0) > 0;
}

// Turns two-factor login on, stores the recovery codes and ends every other session.
export async function enableMfa(userId: string, step: number, codeHashes: string[]): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updated = await client.query(
      `UPDATE users
       SET totp_enabled_at = now(), totp_last_step = $2, password_changed_at = $3, updated_at = now()
       WHERE id = $1 AND totp_secret_enc IS NOT NULL AND totp_enabled_at IS NULL`,
      [userId, step, new Date()],
    );
    if ((updated.rowCount ?? 0) === 0) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query(`DELETE FROM mfa_recovery_codes WHERE user_id = $1`, [userId]);
    for (const hash of codeHashes) {
      await client.query(`INSERT INTO mfa_recovery_codes (user_id, code_hash) VALUES ($1, $2)`, [
        userId,
        hash,
      ]);
    }
    await client.query('COMMIT');
    return true;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function disableMfa(userId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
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
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Remembers the newest code step used. Returns false when the step was already used.
export async function markStepUsed(userId: string, step: number): Promise<boolean> {
  const result = await pool.query(
    `UPDATE users SET totp_last_step = $2
     WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)`,
    [userId, step],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE mfa_recovery_codes SET used_at = now()
     WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
    [userId, codeHash],
  );
  return (result.rowCount ?? 0) > 0;
}

// ----- Login challenges: "your password was right, now enter your code" -----

export async function createChallenge(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await pool.query(
    `DELETE FROM mfa_challenges WHERE user_id = $1 AND (used_at IS NOT NULL OR expires_at < now())`,
    [userId],
  );
  await pool.query(
    `INSERT INTO mfa_challenges (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3::int))`,
    [userId, fingerprint(token), CHALLENGE_MINUTES],
  );
  return token;
}

export async function getOpenChallenge(token: string): Promise<Challenge | null> {
  const result = await pool.query<Challenge>(
    `SELECT id, user_id AS "userId", attempts FROM mfa_challenges
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [fingerprint(token)],
  );
  return result.rows[0] ?? null;
}

// Counts a wrong code. After MAX_CHALLENGE_ATTEMPTS wrong codes the challenge is dead.
export async function bumpChallenge(id: string): Promise<void> {
  await pool.query(
    `UPDATE mfa_challenges
     SET attempts = attempts + 1,
         used_at = CASE WHEN attempts + 1 >= $2 THEN now() ELSE used_at END
     WHERE id = $1`,
    [id, MAX_CHALLENGE_ATTEMPTS],
  );
}

export async function closeChallenge(id: string): Promise<void> {
  await pool.query(`UPDATE mfa_challenges SET used_at = now() WHERE id = $1`, [id]);
}

// File: backend/src/mfa/repository.ts
// END OF FILE