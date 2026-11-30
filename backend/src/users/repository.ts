// Project: Via Nostra
// File: backend/src/users/repository.ts
// Purpose: All database queries about user accounts: create, find, search with
//          filters, change roles, suspend or reactivate, count by role, and the
//          account security queries (passwords, email confirmation, profile, failed
//          logins and ending sessions).

import { pool } from '../db.js';

export type AccountType = 'individual' | 'company';
export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type UserRole =
  | 'renter'
  | 'owner'
  | 'support_agent'
  | 'verification_officer'
  | 'hub_manager'
  | 'finance_admin'
  | 'content_moderator'
  | 'super_admin';

export type User = {
  id: string;
  email: string;
  fullName: string;
  accountType: AccountType;
  companyName: string | null;
  roles: UserRole[];
  verificationStatus: VerificationStatus;
  isActive: boolean;
  createdAt: Date;
  emailVerifiedAt: Date | null;
  phone: string | null;
  passwordChangedAt: Date | null;
};

export type UserWithPassword = User & {
  passwordHash: string;
  failedLogins: number;
  lockedUntil: Date | null;
};

export type NewUser = {
  email: string;
  passwordHash: string;
  fullName: string;
  accountType: AccountType;
  companyName: string | null;
  roles: UserRole[];
};

export type UserFilters = {
  search?: string;
  role?: UserRole;
  verificationStatus?: VerificationStatus;
  isActive?: boolean;
  limit: number;
  offset: number;
};

const USER_COLUMNS = `
  id,
  email,
  full_name AS "fullName",
  account_type AS "accountType",
  company_name AS "companyName",
  roles,
  verification_status AS "verificationStatus",
  is_active AS "isActive",
  created_at AS "createdAt",
  email_verified_at AS "emailVerifiedAt",
  phone,
  password_changed_at AS "passwordChangedAt"
`;

const PASSWORD_COLUMNS = `
  password_hash AS "passwordHash",
  failed_logins AS "failedLogins",
  locked_until AS "lockedUntil"
`;

export async function createUser(input: NewUser): Promise<User> {
  const result = await pool.query<User>(
    `INSERT INTO users (email, password_hash, full_name, account_type, company_name, roles)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${USER_COLUMNS}`,
    [
      input.email,
      input.passwordHash,
      input.fullName,
      input.accountType,
      input.companyName,
      input.roles,
    ],
  );
  const user = result.rows[0];
  if (!user) {
    throw new Error('The user was not created');
  }
  return user;
}

export async function findUserById(id: string): Promise<User | null> {
  const result = await pool.query<User>(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const result = await pool.query<User>(
    `SELECT ${USER_COLUMNS} FROM users WHERE lower(email) = $1`,
    [email.toLowerCase()],
  );
  return result.rows[0] ?? null;
}

export async function findUserWithPasswordByEmail(
  email: string,
): Promise<UserWithPassword | null> {
  const result = await pool.query<UserWithPassword>(
    `SELECT ${USER_COLUMNS}, ${PASSWORD_COLUMNS}
     FROM users WHERE lower(email) = $1`,
    [email.toLowerCase()],
  );
  return result.rows[0] ?? null;
}

export async function findUserWithPasswordById(id: string): Promise<UserWithPassword | null> {
  const result = await pool.query<UserWithPassword>(
    `SELECT ${USER_COLUMNS}, ${PASSWORD_COLUMNS} FROM users WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

// ----- Account security -----

// Saves a new password, ends every older session and lifts any account lock.
export async function setPassword(id: string, passwordHash: string): Promise<void> {
  await pool.query(
    `UPDATE users
     SET password_hash = $2, password_changed_at = now(), failed_logins = 0,
         locked_until = NULL, updated_at = now()
     WHERE id = $1`,
    [id, passwordHash],
  );
}

export async function revokeSessions(id: string): Promise<void> {
  await pool.query(
    `UPDATE users SET password_changed_at = now(), updated_at = now() WHERE id = $1`,
    [id],
  );
}

export async function markEmailVerified(id: string): Promise<void> {
  await pool.query(
    `UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
     WHERE id = $1`,
    [id],
  );
}

export async function updateProfile(
  id: string,
  changes: { fullName?: string; phone?: string | null },
): Promise<User | null> {
  const sets: string[] = [];
  const params: unknown[] = [];
  if (changes.fullName !== undefined) {
    params.push(changes.fullName);
    sets.push(`full_name = $${params.length}`);
  }
  if (changes.phone !== undefined) {
    params.push(changes.phone);
    sets.push(`phone = $${params.length}`);
  }
  if (sets.length === 0) {
    return findUserById(id);
  }
  params.push(id);
  const result = await pool.query<User>(
    `UPDATE users SET ${sets.join(', ')}, updated_at = now()
     WHERE id = $${params.length} RETURNING ${USER_COLUMNS}`,
    params,
  );
  return result.rows[0] ?? null;
}

// Counts a failed login. After maxAttempts in a row the account is locked for lockMinutes.
export async function recordFailedLogin(
  id: string,
  maxAttempts: number,
  lockMinutes: number,
): Promise<Date | null> {
  const result = await pool.query<{ lockedUntil: Date | null }>(
    `UPDATE users SET
       failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
       locked_until = CASE WHEN failed_logins + 1 >= $2
                           THEN now() + make_interval(mins => $3::int) ELSE locked_until END
     WHERE id = $1
     RETURNING locked_until AS "lockedUntil"`,
    [id, maxAttempts, lockMinutes],
  );
  return result.rows[0]?.lockedUntil ?? null;
}

export async function clearFailedLogins(id: string): Promise<void> {
  await pool.query(`UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1`, [id]);
}

// ----- Staff tools -----

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

export async function listUsers(
  filters: UserFilters,
): Promise<{ items: User[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filters.search) {
    params.push(`%${escapeLike(filters.search)}%`);
    conditions.push(
      `(email ILIKE $${params.length} OR full_name ILIKE $${params.length})`,
    );
  }
  if (filters.role) {
    params.push(filters.role);
    conditions.push(`$${params.length} = ANY(roles)`);
  }
  if (filters.verificationStatus) {
    params.push(filters.verificationStatus);
    conditions.push(`verification_status = $${params.length}`);
  }
  if (filters.isActive !== undefined) {
    params.push(filters.isActive);
    conditions.push(`is_active = $${params.length}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const totalResult = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM users ${where}`,
    params,
  );

  params.push(filters.limit, filters.offset);
  const itemsResult = await pool.query<User>(
    `SELECT ${USER_COLUMNS} FROM users ${where}
     ORDER BY created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return { items: itemsResult.rows, total: totalResult.rows[0]?.count ?? 0 };
}

export async function setUserRoles(id: string, roles: UserRole[]): Promise<User | null> {
  const result = await pool.query<User>(
    `UPDATE users SET roles = $2, updated_at = now()
     WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [id, roles],
  );
  return result.rows[0] ?? null;
}

export async function setUserActive(id: string, isActive: boolean): Promise<User | null> {
  const result = await pool.query<User>(
    `UPDATE users SET is_active = $2, updated_at = now()
     WHERE id = $1 RETURNING ${USER_COLUMNS}`,
    [id, isActive],
  );
  return result.rows[0] ?? null;
}

export async function countUsersWithRole(role: UserRole): Promise<number> {
  const result = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM users WHERE $1 = ANY(roles)`,
    [role],
  );
  return result.rows[0]?.count ?? 0;
}

// File: backend/src/users/repository.ts
// END OF FILE