// Project: Via Nostra
// File: backend/src/favourites/routes.ts
// Purpose: The web addresses for saved cars: save a car and remove it (both safe to
//          repeat), ask whether a car is saved, and list the saved cars, newest first.
//          Only cars that can be booked right now (live, from verified owners at an open
//          hub) can be saved or are listed. A person can save up to 200.

import type { FastifyInstance } from 'fastify';
import { currentAccount, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';

const MAX_FAVOURITES = 200;

const VISIBLE = `
  c.status = 'live' AND h.is_active = true
  AND u.is_active = true AND u.verification_status = 'verified'
`;

type Row = {
  id: string;
  make: string;
  model: string;
  year: number;
  color: string | null;
  seats: number;
  transmission: string;
  fuelType: string;
  description: string | null;
  currency: string;
  dailyPriceMinor: number;
  depositMinor: number;
  minRentalDays: number;
  maxRentalDays: number;
  liveAt: Date | null;
  coverPhotoId: string | null;
  hubId: string;
  hubName: string;
  hubCity: string;
  hubCountryCode: string;
  ownerDisplayName: string;
  ownerAccountType: string;
};

export async function favouriteRoutes(app: FastifyInstance): Promise<void> {
  app.get('/favourites', { preHandler: requireUser }, async (request, reply) => {
    const query = paginationSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const userId = currentAccount(request).id;

    const total = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count
       FROM favourites f
       JOIN cars c ON c.id = f.car_id
       JOIN hubs h ON h.id = c.hub_id
       JOIN users u ON u.id = c.owner_id
       WHERE f.user_id = $1 AND ${VISIBLE}`,
      [userId],
    );
    const rows = await pool.query<Row>(
      `SELECT c.id, c.make, c.model, c.year, c.color, c.seats, c.transmission,
              c.fuel_type AS "fuelType", c.description, c.currency,
              c.daily_price_minor AS "dailyPriceMinor", c.deposit_minor AS "depositMinor",
              c.min_rental_days AS "minRentalDays", c.max_rental_days AS "maxRentalDays",
              c.live_at AS "liveAt",
              (SELECT p.id FROM car_photos p
               WHERE p.car_id = c.id AND p.kind = 'listing'
               ORDER BY p.position, p.created_at LIMIT 1) AS "coverPhotoId",
              h.id AS "hubId", h.name AS "hubName", h.city AS "hubCity",
              h.country_code AS "hubCountryCode",
              COALESCE(u.company_name, split_part(u.full_name, ' ', 1)) AS "ownerDisplayName",
              u.account_type AS "ownerAccountType"
       FROM favourites f
       JOIN cars c ON c.id = f.car_id
       JOIN hubs h ON h.id = c.hub_id
       JOIN users u ON u.id = c.owner_id
       WHERE f.user_id = $1 AND ${VISIBLE}
       ORDER BY f.created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, query.data.limit, query.data.offset],
    );

    const items = rows.rows.map((row) => {
      const { hubId, hubName, hubCity, hubCountryCode, ownerDisplayName, ownerAccountType, ...car } = row;
      return {
        ...car,
        hub: { id: hubId, name: hubName, city: hubCity, countryCode: hubCountryCode },
        owner: { displayName: ownerDisplayName, accountType: ownerAccountType },
      };
    });
    return { items, total: total.rows[0]?.count ?? 0, limit: query.data.limit, offset: query.data.offset };
  });

  app.get('/cars/:id/favourite', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const found = await pool.query(`SELECT 1 FROM favourites WHERE user_id = $1 AND car_id = $2`, [
      currentAccount(request).id,
      params.data.id,
    ]);
    return { favourited: (found.rowCount ?? 0) > 0 };
  });

  app.put(
    '/cars/:id/favourite',
    { preHandler: requireUser, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const userId = currentAccount(request).id;

      const live = await pool.query(
        `SELECT 1 FROM cars c
         JOIN hubs h ON h.id = c.hub_id
         JOIN users u ON u.id = c.owner_id
         WHERE c.id = $1 AND ${VISIBLE}`,
        [params.data.id],
      );
      if ((live.rowCount ?? 0) === 0) {
        return sendError(reply, 404, 'Not Found', 'This car is not available to save');
      }

      const already = await pool.query(`SELECT 1 FROM favourites WHERE user_id = $1 AND car_id = $2`, [
        userId,
        params.data.id,
      ]);
      if ((already.rowCount ?? 0) === 0) {
        const count = await pool.query<{ count: number }>(
          `SELECT count(*)::int AS count FROM favourites WHERE user_id = $1`,
          [userId],
        );
        if ((count.rows[0]?.count ?? 0) >= MAX_FAVOURITES) {
          return sendError(reply, 409, 'Conflict', `You can save up to ${MAX_FAVOURITES} cars. Remove some first`);
        }
        await pool.query(
          `INSERT INTO favourites (user_id, car_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [userId, params.data.id],
        );
      }
      return { favourited: true };
    },
  );

  app.delete('/cars/:id/favourite', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    await pool.query(`DELETE FROM favourites WHERE user_id = $1 AND car_id = $2`, [
      currentAccount(request).id,
      params.data.id,
    ]);
    return { favourited: false };
  });
}

// File: backend/src/favourites/routes.ts
// END OF FILE