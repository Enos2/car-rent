// Project: Via Nostra
// File: backend/src/reviews/reputation.ts
// Purpose: Looks up the average rating of people, as an owner and as a renter. A
//          person can only see the rating of someone they share a booking with
//          (staff with user access can see anyone's).

import { pool } from '../db.js';

export type RatingSummary = { average: number | null; count: number };
export type Reputation = { userId: string; asOwner: RatingSummary; asRenter: RatingSummary };

export async function getReputations(
  requesterId: string,
  ids: string[],
  isStaff: boolean,
): Promise<Reputation[]> {
  const result = await pool.query<{
    userId: string;
    ownerAverage: number | null;
    ownerCount: number;
    renterAverage: number | null;
    renterCount: number;
  }>(
    `SELECT u.id AS "userId",
            round(avg(r.rating) FILTER (WHERE r.direction = 'renter_to_owner' AND r.is_hidden = false)::numeric, 1)::float8
              AS "ownerAverage",
            (count(r.id) FILTER (WHERE r.direction = 'renter_to_owner' AND r.is_hidden = false))::int
              AS "ownerCount",
            round(avg(r.rating) FILTER (WHERE r.direction = 'owner_to_renter' AND r.is_hidden = false)::numeric, 1)::float8
              AS "renterAverage",
            (count(r.id) FILTER (WHERE r.direction = 'owner_to_renter' AND r.is_hidden = false))::int
              AS "renterCount"
     FROM users u
     LEFT JOIN reviews r ON r.subject_id = u.id
     WHERE u.id = ANY($1::uuid[])
       AND ($3::boolean OR EXISTS (
         SELECT 1 FROM bookings b
         WHERE (b.renter_id = $2 AND b.owner_id = u.id)
            OR (b.owner_id = $2 AND b.renter_id = u.id)))
     GROUP BY u.id`,
    [ids, requesterId, isStaff],
  );
  return result.rows.map((row) => ({
    userId: row.userId,
    asOwner: { average: row.ownerAverage, count: row.ownerCount },
    asRenter: { average: row.renterAverage, count: row.renterCount },
  }));
}

// File: backend/src/reviews/reputation.ts
// END OF FILE