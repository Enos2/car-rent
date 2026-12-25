// Project: Via Nostra
// File: backend/src/admin/safeguards.ts
// Purpose: Changes to an account's staff ranks or its suspension that must never leave the
//          site without an active super admin. Everything that could reduce the number of
//          active super admins runs under one lock, so two such changes made at the same
//          moment happen one after the other, and the second sees the result of the first.
//          Also refuses to reactivate a deleted account and to give staff ranks to an
//          inactive one.

import type pg from 'pg';
import { pool } from '../db.js';
import type { UserRole } from '../users/repository.js';

// One lock number for everything that can reduce the number of active super admins.
const SUPER_ADMIN_LOCK = 7_311_001;

export type SafeguardOutcome =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'last_super_admin' | 'deleted' | 'inactive' };

type Row = { roles: string[]; isActive: boolean; deleted: boolean };

async function inLockedTransaction(
  work: (client: pg.PoolClient) => Promise<SafeguardOutcome>,
): Promise<SafeguardOutcome> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [SUPER_ADMIN_LOCK]);
    const outcome = await work(client);
    await client.query(outcome.ok ? 'COMMIT' : 'ROLLBACK');
    return outcome;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function load(client: pg.PoolClient, id: string): Promise<Row | null> {
  const result = await client.query<Row>(
    `SELECT roles, is_active AS "isActive", (deleted_at IS NOT NULL) AS deleted
     FROM users WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return result.rows[0] ?? null;
}

// How many active super admins there would be besides this person.
async function otherActiveSuperAdmins(client: pg.PoolClient, excludeId: string): Promise<number> {
  const result = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM users
     WHERE id <> $1 AND is_active = true AND deleted_at IS NULL AND 'super_admin' = ANY(roles)`,
    [excludeId],
  );
  return result.rows[0]?.count ?? 0;
}

export function replaceRolesSafely(targetId: string, newRoles: UserRole[]): Promise<SafeguardOutcome> {
  return inLockedTransaction(async (client) => {
    const row = await load(client, targetId);
    if (!row) {
      return { ok: false, reason: 'not_found' };
    }
    // Taking ranks away from an inactive account is fine; giving it new ranks is not.
    const addsRoles = newRoles.some((role) => !row.roles.includes(role));
    if (addsRoles && row.deleted) {
      return { ok: false, reason: 'deleted' };
    }
    if (addsRoles && !row.isActive) {
      return { ok: false, reason: 'inactive' };
    }
    const losesSuperAdmin =
      row.isActive && row.roles.includes('super_admin') && !newRoles.includes('super_admin');
    if (losesSuperAdmin && (await otherActiveSuperAdmins(client, targetId)) < 1) {
      return { ok: false, reason: 'last_super_admin' };
    }
    await client.query(`UPDATE users SET roles = $2, updated_at = now() WHERE id = $1`, [targetId, newRoles]);
    return { ok: true };
  });
}

export function setActiveSafely(targetId: string, isActive: boolean): Promise<SafeguardOutcome> {
  return inLockedTransaction(async (client) => {
    const row = await load(client, targetId);
    if (!row) {
      return { ok: false, reason: 'not_found' };
    }
    if (isActive && row.deleted) {
      return { ok: false, reason: 'deleted' };
    }
    const losesSuperAdmin = !isActive && row.isActive && row.roles.includes('super_admin');
    if (losesSuperAdmin && (await otherActiveSuperAdmins(client, targetId)) < 1) {
      return { ok: false, reason: 'last_super_admin' };
    }
    await client.query(`UPDATE users SET is_active = $2, updated_at = now() WHERE id = $1`, [targetId, isActive]);
    return { ok: true };
  });
}

// File: backend/src/admin/safeguards.ts
// END OF FILE