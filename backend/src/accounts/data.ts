// Project: Via Nostra
// File: backend/src/accounts/data.ts
// Purpose: The privacy tools: gathers everything we hold about a person for them to
//          download, finds the things that must be finished before an account can be
//          deleted, and erases the person's personal details and documents while
//          keeping the financial records the law requires. Support messages are matched by
//          email address, so they count only when that address is confirmed.

import { isStaff } from '../auth/permissions.js';
import { pool } from '../db.js';
import type { User } from '../users/repository.js';

async function rows(sql: string, params: unknown[]): Promise<unknown[]> {
  const result = await pool.query(sql, params);
  return result.rows;
}

export async function exportUserData(user: User): Promise<Record<string, unknown>> {
  const id = user.id;
  const [
    terms,
    cars,
    bookings,
    reviews,
    payouts,
    notifications,
    disputes,
    disputeMessages,
    reports,
    promotions,
    verificationRequests,
    verificationDocuments,
    supportMessages,
  ] = await Promise.all([
    rows(
      `SELECT terms_version AS "termsVersion", terms_accepted_at AS "termsAcceptedAt"
       FROM users WHERE id = $1`,
      [id],
    ),
    rows(
      `SELECT id, make, model, year, plate_number AS "plateNumber", status, currency,
              daily_price_minor AS "dailyPriceMinor", deposit_minor AS "depositMinor",
              created_at AS "createdAt"
       FROM cars WHERE owner_id = $1 ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT id, car_id AS "carId",
              CASE WHEN renter_id = $1 THEN 'renter' ELSE 'owner' END AS "myRole",
              status, to_char(start_date, 'YYYY-MM-DD') AS "startDate",
              to_char(end_date, 'YYYY-MM-DD') AS "endDate", currency,
              subtotal_minor AS "subtotalMinor", deposit_minor AS "depositMinor",
              created_at AS "createdAt"
       FROM bookings WHERE renter_id = $1 OR owner_id = $1 ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT id, booking_id AS "bookingId",
              CASE WHEN author_id = $1 THEN 'written by me' ELSE 'about me' END AS kind,
              direction, rating, comment, created_at AS "createdAt"
       FROM reviews
       WHERE author_id = $1 OR (subject_id = $1 AND is_hidden = false)
       ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT id, amount_minor AS "amountMinor", currency, status, destination,
              created_at AS "createdAt"
       FROM payouts WHERE owner_id = $1 ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT kind, title, body, read_at AS "readAt", created_at AS "createdAt"
       FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1000`,
      [id],
    ),
    rows(
      `SELECT d.id, d.category, d.description, d.status, d.created_at AS "createdAt"
       FROM disputes d JOIN bookings b ON b.id = d.booking_id
       WHERE b.renter_id = $1 OR b.owner_id = $1 ORDER BY d.created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT dispute_id AS "disputeId", body, created_at AS "createdAt"
       FROM dispute_messages WHERE author_id = $1 ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT target_type AS "targetType", target_id AS "targetId", reason, details, status,
              created_at AS "createdAt"
       FROM reports WHERE reporter_id = $1 ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT id, car_id AS "carId", headline, body, status, created_at AS "createdAt"
       FROM promotions WHERE owner_id = $1 ORDER BY created_at LIMIT 5000`,
      [id],
    ),
    rows(
      `SELECT kind, status, submitted_at AS "submittedAt", reviewed_at AS "reviewedAt",
              rejection_reason AS "rejectionReason"
       FROM verification_requests WHERE user_id = $1 ORDER BY created_at LIMIT 1000`,
      [id],
    ),
    rows(
      `SELECT doc_type AS "docType", original_name AS "originalName", mime_type AS "mimeType",
              size_bytes AS "sizeBytes", created_at AS "createdAt"
       FROM verification_documents WHERE user_id = $1 ORDER BY created_at LIMIT 1000`,
      [id],
    ),
    rows(
      `SELECT s.name, s.subject, s.message, s.reply, s.created_at AS "createdAt"
       FROM support_requests s JOIN users u ON u.email = s.email
       WHERE u.id = $1 AND u.email_verified_at IS NOT NULL ORDER BY s.created_at LIMIT 1000`,
      [id],
    ),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    note: 'Your passwords, other people\'s private details and our internal notes are not included. Identity document files are not included, only a list of what you uploaded.',
    profile: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      accountType: user.accountType,
      companyName: user.companyName,
      roles: user.roles,
      verificationStatus: user.verificationStatus,
      emailVerified: user.emailVerifiedAt !== null,
      createdAt: user.createdAt,
      terms: terms[0] ?? null,
    },
    cars,
    bookings,
    reviews,
    payouts,
    notifications,
    disputes,
    disputeMessages,
    reportsFiled: reports,
    promotions,
    supportMessages,
    verification: { requests: verificationRequests, documents: verificationDocuments },
  };
}

// The things that must be finished before an account can be deleted. Empty = deletable.
export async function getDeletionBlockers(
  userId: string,
  roles: readonly string[],
): Promise<string[]> {
  const blockers: string[] = [];

  if (isStaff(roles as Parameters<typeof isStaff>[0])) {
    blockers.push('Staff accounts cannot be deleted here. Ask a super admin to remove your staff rank first');
  }

  const unfinished = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM bookings
     WHERE (renter_id = $1 OR owner_id = $1)
       AND status IN ('pending_payment', 'confirmed', 'handed_over', 'in_progress')`,
    [userId],
  );
  if ((unfinished.rows[0]?.count ?? 0) > 0) {
    blockers.push('You have bookings that are not finished. Finish or cancel them first');
  }

  const disputes = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM disputes d JOIN bookings b ON b.id = d.booking_id
     WHERE d.status = 'open' AND (b.renter_id = $1 OR b.owner_id = $1)`,
    [userId],
  );
  if ((disputes.rows[0]?.count ?? 0) > 0) {
    blockers.push('You have a dispute that is still open');
  }

  const money = await pool.query<{ amount: number }>(
    `SELECT -SUM(amount_minor)::int AS amount FROM ledger_entries
     WHERE user_id = $1 AND account IN ('owner_payable', 'payout_pending')
     GROUP BY currency HAVING SUM(amount_minor) <> 0`,
    [userId],
  );
  if (money.rows.length > 0) {
    blockers.push('You still have earnings to withdraw. Request a payout and wait for it to be paid first');
  }

  const payouts = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM payouts WHERE owner_id = $1 AND status = 'requested'`,
    [userId],
  );
  if ((payouts.rows[0]?.count ?? 0) > 0) {
    blockers.push('You have a payout waiting to be paid');
  }

  const cars = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM cars WHERE owner_id = $1 AND status <> 'retired'`,
    [userId],
  );
  if ((cars.rows[0]?.count ?? 0) > 0) {
    blockers.push('You still have cars on Via Nostra. Remove them first');
  }

  return blockers;
}

// Erases the person's personal details and documents. The account row stays, with the
// person anonymised, because bookings, payments and the ledger must keep their records.
// Returns the stored files that must now be deleted.
export async function anonymizeAccount(userId: string): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const files = await client.query<{ storageKey: string }>(
      `SELECT storage_key AS "storageKey" FROM verification_documents WHERE user_id = $1
       UNION ALL
       SELECT d.storage_key FROM car_documents d JOIN cars c ON c.id = d.car_id
       WHERE c.owner_id = $1`,
      [userId],
    );

    await client.query(`DELETE FROM verification_documents WHERE user_id = $1`, [userId]);
    await client.query(
      `DELETE FROM car_documents WHERE car_id IN (SELECT id FROM cars WHERE owner_id = $1)`,
      [userId],
    );
    // Must run before the email address is replaced below.
    await client.query(
      `DELETE FROM support_requests
       WHERE email = (SELECT email FROM users WHERE id = $1 AND email_verified_at IS NOT NULL)`,
      [userId],
    );
    await client.query(`DELETE FROM notifications WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM account_tokens WHERE user_id = $1`, [userId]);
    await client.query(
      `UPDATE users
       SET email = 'deleted-' || id::text || '@deleted.invalid',
           full_name = 'Deleted user',
           company_name = NULL,
           phone = NULL,
           password_hash = 'deleted-account',
           roles = ARRAY[]::text[],
           is_active = false,
           email_verified_at = NULL,
           verification_status = 'unverified',
           failed_logins = 0,
           locked_until = NULL,
           password_changed_at = now(),
           deleted_at = now(),
           updated_at = now()
       WHERE id = $1`,
      [userId],
    );

    await client.query('COMMIT');
    return files.rows.map((row) => row.storageKey);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// File: backend/src/accounts/data.ts
// END OF FILE