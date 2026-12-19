// Project: Via Nostra
// File: backend/src/owners/routes.ts
// Purpose: The public pages about an owner, so renters can judge who they rent from. An owner's
//          profile: their name (the company name, or only the first name of a person), whether
//          they are verified, since when they have been a member, their rating (only visible
//          renter ratings count, never hidden ones or the owner's own ratings of renters), how
//          many rentals they completed, the latest reviews with the car each was for, and their
//          cars that can be rented now. And a short summary of the owner of one car for the car's
//          page. Nothing private is ever shown: no email, no phone, no full name.

import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';

type OwnerRow = {
  id: string;
  displayName: string;
  accountType: string;
  memberSince: Date;
  verified: boolean;
};

async function loadOwner(ownerId: string): Promise<OwnerRow | null> {
  const result = await pool.query<OwnerRow>(
    `SELECT u.id, COALESCE(NULLIF(u.company_name, ''), split_part(u.full_name, ' ', 1)) AS "displayName",
            u.account_type::text AS "accountType", u.created_at AS "memberSince",
            (u.verification_status = 'verified') AS verified
     FROM users u
     WHERE u.id = $1 AND u.is_active = true AND u.roles @> ARRAY['owner']::text[]`,
    [ownerId],
  );
  return result.rows[0] ?? null;
}

// The owner's rating (what renters said) and how many rentals they completed.
async function loadNumbers(ownerId: string): Promise<{
  rating: { average: number | null; count: number };
  completedRentals: number;
}> {
  const [rating, completed] = await Promise.all([
    pool.query<{ average: number | null; count: number }>(
      `SELECT round(avg(rating)::numeric, 1)::float8 AS average, count(*)::int AS count
       FROM reviews
       WHERE subject_id = $1 AND direction = 'renter_to_owner' AND is_hidden = false`,
      [ownerId],
    ),
    pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM bookings WHERE owner_id = $1 AND status = 'completed'`,
      [ownerId],
    ),
  ]);
  return {
    rating: rating.rows[0] ?? { average: null, count: 0 },
    completedRentals: completed.rows[0]?.count ?? 0,
  };
}

export async function ownerProfileRoutes(app: FastifyInstance): Promise<void> {
  // The profile page of an owner.
  app.get('/owners/:id', async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const query = paginationSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const owner = await loadOwner(params.data.id);
    if (!owner) {
      return sendError(reply, 404, 'Not Found', 'Owner not found');
    }

    const [numbers, reviews, cars] = await Promise.all([
      loadNumbers(owner.id),
      pool.query<{
        id: string;
        rating: number;
        comment: string | null;
        authorFirstName: string;
        createdAt: Date;
        carMake: string;
        carModel: string;
      }>(
        `SELECT r.id, r.rating, r.comment, split_part(u.full_name, ' ', 1) AS "authorFirstName",
                r.created_at AS "createdAt", c.make AS "carMake", c.model AS "carModel"
         FROM reviews r
         JOIN users u ON u.id = r.author_id
         JOIN cars c ON c.id = r.car_id
         WHERE r.subject_id = $1 AND r.direction = 'renter_to_owner' AND r.is_hidden = false
         ORDER BY r.created_at DESC LIMIT $2 OFFSET $3`,
        [owner.id, query.data.limit, query.data.offset],
      ),
      pool.query<{
        id: string;
        make: string;
        model: string;
        year: number;
        currency: string;
        dailyPriceMinor: number;
        city: string;
        coverPhotoId: string | null;
      }>(
        `SELECT c.id, c.make, c.model, c.year, c.currency, c.daily_price_minor AS "dailyPriceMinor",
                h.city,
                (SELECT p.id FROM car_photos p
                 WHERE p.car_id = c.id AND p.kind = 'listing'
                 ORDER BY p.position, p.created_at LIMIT 1) AS "coverPhotoId"
         FROM cars c
         JOIN hubs h ON h.id = c.hub_id
         JOIN users u ON u.id = c.owner_id
         WHERE c.owner_id = $1 AND c.status = 'live' AND h.is_active = true
           AND u.verification_status = 'verified'
         ORDER BY c.live_at DESC NULLS LAST, c.id
         LIMIT 50`,
        [owner.id],
      ),
    ]);

    return {
      owner,
      rating: numbers.rating,
      completedRentals: numbers.completedRentals,
      reviews: reviews.rows,
      cars: cars.rows.map((car) => ({ ...car, currency: car.currency.trim() })),
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  // The owner of one car, for the car's page.
  app.get('/cars/:id/owner', async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const car = await pool.query<{ ownerId: string }>(
      `SELECT owner_id AS "ownerId" FROM cars WHERE id = $1 AND status = 'live'`,
      [params.data.id],
    );
    const ownerId = car.rows[0]?.ownerId;
    const owner = ownerId ? await loadOwner(ownerId) : null;
    if (!owner) {
      return sendError(reply, 404, 'Not Found', 'Owner not found');
    }
    const numbers = await loadNumbers(owner.id);
    return { owner, rating: numbers.rating, completedRentals: numbers.completedRentals };
  });
}

// File: backend/src/owners/routes.ts
// END OF FILE