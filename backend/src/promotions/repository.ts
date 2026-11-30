// Project: Via Nostra
// File: backend/src/promotions/repository.ts
// Purpose: Database work for promotions: an owner promotes a live car (with limits
//          against spam), lists and removes their promotions, staff hide and restore
//          promotions, and the ranked home feed that shows promotions of live cars
//          from verified owners.

import { pool } from '../db.js';
import { isUniqueViolation } from '../http.js';

export const MAX_ACTIVE_PROMOTIONS = 3;
export const FEED_PER_OWNER = 2;
export const HIDDEN_BLOCK_DAYS = 7;

export type PromotionStatus = 'active' | 'removed' | 'hidden';
export type EffectiveStatus = 'active' | 'expired' | 'removed' | 'hidden';

export type Promotion = {
  id: string;
  carId: string;
  ownerId: string;
  headline: string;
  body: string | null;
  status: PromotionStatus;
  hiddenReason: string | null;
  expiresAt: Date;
  createdAt: Date;
};

export type OwnerPromotion = Promotion & {
  effectiveStatus: EffectiveStatus;
  carMake: string;
  carModel: string;
  plateNumber: string;
  carStatus: string;
};

export type AdminPromotion = OwnerPromotion & { ownerName: string; ownerEmail: string };

export type FeedItem = {
  promotionId: string;
  headline: string;
  body: string | null;
  createdAt: Date;
  expiresAt: Date;
  car: {
    id: string;
    make: string;
    model: string;
    year: number;
    seats: number;
    transmission: string;
    fuelType: string;
    currency: string;
    dailyPriceMinor: number;
    coverPhotoId: string | null;
  };
  hub: { id: string; name: string; city: string; countryCode: string };
  owner: { displayName: string; accountType: string };
  rating: { average: number | null; count: number };
};

const PROMO_COLUMNS = `
  p.id, p.car_id AS "carId", p.owner_id AS "ownerId", p.headline, p.body, p.status,
  p.hidden_reason AS "hiddenReason", p.expires_at AS "expiresAt", p.created_at AS "createdAt"
`;

const EFFECTIVE_STATUS = `
  CASE WHEN p.status = 'active' AND p.expires_at <= now() THEN 'expired' ELSE p.status::text END
`;

const WITH_CAR = `
  ${EFFECTIVE_STATUS} AS "effectiveStatus",
  c.make AS "carMake", c.model AS "carModel", c.plate_number AS "plateNumber",
  c.status::text AS "carStatus"
`;

// ----- Owner: create, list, remove -----

export type CreatePromotionOutcome =
  | { ok: true; promotion: Promotion }
  | { ok: false; reason: 'not_found' | 'not_live' | 'blocked' | 'limit' | 'duplicate' };

export async function createPromotion(input: {
  ownerId: string;
  carId: string;
  headline: string;
  body: string | null;
  days: number;
}): Promise<CreatePromotionOutcome> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the car so two promotions of the same car cannot be created at once.
    const car = await client.query<{ status: string; ownerOk: boolean }>(
      `SELECT c.status::text AS status,
              (u.is_active AND u.verification_status = 'verified') AS "ownerOk"
       FROM cars c JOIN users u ON u.id = c.owner_id
       WHERE c.id = $1 AND c.owner_id = $2
       FOR UPDATE OF c`,
      [input.carId, input.ownerId],
    );
    const row = car.rows[0];
    if (!row) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'not_found' };
    }
    if (row.status !== 'live' || !row.ownerOk) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'not_live' };
    }

    const blocked = await client.query(
      `SELECT 1 FROM promotions
       WHERE car_id = $1 AND status = 'hidden'
         AND updated_at > now() - make_interval(days => $2::int)
       LIMIT 1`,
      [input.carId, HIDDEN_BLOCK_DAYS],
    );
    if ((blocked.rowCount ?? 0) > 0) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'blocked' };
    }

    // Promotions that ran out of time stop counting against the owner.
    await client.query(
      `UPDATE promotions SET status = 'removed', updated_at = now()
       WHERE owner_id = $1 AND status = 'active' AND expires_at <= now()`,
      [input.ownerId],
    );
    const active = await client.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM promotions WHERE owner_id = $1 AND status = 'active'`,
      [input.ownerId],
    );
    if ((active.rows[0]?.count ?? 0) >= MAX_ACTIVE_PROMOTIONS) {
      await client.query('ROLLBACK');
      return { ok: false, reason: 'limit' };
    }

    const inserted = await client.query<Promotion>(
      `INSERT INTO promotions AS p (car_id, owner_id, headline, body, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(days => $5::int))
       RETURNING ${PROMO_COLUMNS}`,
      [input.carId, input.ownerId, input.headline, input.body, input.days],
    );
    const promotion = inserted.rows[0];
    if (!promotion) {
      throw new Error('The promotion was not saved');
    }
    await client.query('COMMIT');
    return { ok: true, promotion };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (isUniqueViolation(error)) {
      return { ok: false, reason: 'duplicate' };
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function listOwnerPromotions(ownerId: string): Promise<OwnerPromotion[]> {
  const result = await pool.query<OwnerPromotion>(
    `SELECT ${PROMO_COLUMNS}, ${WITH_CAR}
     FROM promotions p JOIN cars c ON c.id = p.car_id
     WHERE p.owner_id = $1
     ORDER BY p.created_at DESC LIMIT 50`,
    [ownerId],
  );
  return result.rows;
}

export async function removePromotion(id: string, ownerId: string): Promise<boolean> {
  const result = await pool.query(
    `UPDATE promotions SET status = 'removed', updated_at = now()
     WHERE id = $1 AND owner_id = $2 AND status = 'active'`,
    [id, ownerId],
  );
  return (result.rowCount ?? 0) > 0;
}

// ----- Staff: list, hide, restore -----

export async function listAdminPromotions(filters: {
  status: PromotionStatus;
  limit: number;
  offset: number;
}): Promise<{ items: AdminPromotion[]; total: number }> {
  const total = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM promotions WHERE status = $1`,
    [filters.status],
  );
  const items = await pool.query<AdminPromotion>(
    `SELECT ${PROMO_COLUMNS}, ${WITH_CAR},
            COALESCE(u.company_name, u.full_name) AS "ownerName", u.email AS "ownerEmail"
     FROM promotions p
     JOIN cars c ON c.id = p.car_id
     JOIN users u ON u.id = p.owner_id
     WHERE p.status = $1
     ORDER BY p.created_at DESC
     LIMIT $2 OFFSET $3`,
    [filters.status, filters.limit, filters.offset],
  );
  return { items: items.rows, total: total.rows[0]?.count ?? 0 };
}

export async function hidePromotion(
  id: string,
  staffId: string,
  reason: string,
): Promise<Promotion | null> {
  const result = await pool.query<Promotion>(
    `UPDATE promotions AS p
     SET status = 'hidden', hidden_reason = $3, hidden_by = $2, updated_at = now()
     WHERE p.id = $1 AND p.status = 'active'
     RETURNING ${PROMO_COLUMNS}`,
    [id, staffId, reason],
  );
  return result.rows[0] ?? null;
}

export type ShowOutcome =
  | { ok: true; promotion: Promotion }
  | { ok: false; reason: 'state' | 'duplicate' };

export async function showPromotion(id: string): Promise<ShowOutcome> {
  try {
    const result = await pool.query<Promotion>(
      `UPDATE promotions AS p
       SET status = 'active', hidden_reason = NULL, hidden_by = NULL, updated_at = now()
       WHERE p.id = $1 AND p.status = 'hidden'
       RETURNING ${PROMO_COLUMNS}`,
      [id],
    );
    const promotion = result.rows[0];
    return promotion ? { ok: true, promotion } : { ok: false, reason: 'state' };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, reason: 'duplicate' };
    }
    throw error;
  }
}

// ----- The home feed -----

// Each promotion gets a score: newer is better (a "half-life" of about two days), as are
// better-rated and more-reviewed cars, and cars in the city or country the visitor asked
// for. No owner can fill the feed: at most FEED_PER_OWNER promotions per owner.
const FEED_SQL = `
  WITH ratings AS (
    SELECT car_id,
           round(avg(rating)::numeric, 1)::float8 AS average,
           count(*)::int AS review_count
    FROM reviews
    WHERE direction = 'renter_to_owner' AND is_hidden = false
    GROUP BY car_id
  ),
  candidates AS (
    SELECT p.id AS "promotionId", p.headline, p.body,
           p.created_at AS "createdAt", p.expires_at AS "expiresAt", p.owner_id AS "ownerId",
           c.id AS "carId", c.make, c.model, c.year, c.seats, c.transmission::text AS transmission,
           c.fuel_type::text AS "fuelType", c.currency, c.daily_price_minor AS "dailyPriceMinor",
           h.id AS "hubId", h.name AS "hubName", h.city AS "hubCity",
           h.country_code AS "hubCountryCode",
           COALESCE(u.company_name, split_part(u.full_name, ' ', 1)) AS "ownerDisplayName",
           u.account_type::text AS "ownerAccountType",
           (SELECT ph.id FROM car_photos ph
            WHERE ph.car_id = c.id AND ph.kind = 'listing'
            ORDER BY ph.position, ph.created_at LIMIT 1) AS "coverPhotoId",
           r.average AS "ratingAverage", COALESCE(r.review_count, 0) AS "ratingCount",
           (
             100 * exp(-(EXTRACT(EPOCH FROM (now() - p.created_at))::float8 / 3600.0) / 72.0)
             + COALESCE(r.average, 3.5) * 10
             + ln(1 + COALESCE(r.review_count, 0)::float8) * 5
             + CASE WHEN $1::text IS NOT NULL AND lower(h.city) = lower($1::text) THEN 40 ELSE 0 END
             + CASE WHEN $2::text IS NOT NULL AND h.country_code = $2::text THEN 15 ELSE 0 END
           ) AS score
    FROM promotions p
    JOIN cars c ON c.id = p.car_id
    JOIN hubs h ON h.id = c.hub_id
    JOIN users u ON u.id = p.owner_id
    LEFT JOIN ratings r ON r.car_id = c.id
    WHERE p.status = 'active' AND p.expires_at > now()
      AND c.status = 'live' AND h.is_active = true
      AND u.is_active = true AND u.verification_status = 'verified'
  ),
  ranked AS (
    SELECT *, row_number() OVER (PARTITION BY "ownerId" ORDER BY score DESC) AS rn
    FROM candidates
  )
`;

type FeedRow = {
  promotionId: string;
  headline: string;
  body: string | null;
  createdAt: Date;
  expiresAt: Date;
  carId: string;
  make: string;
  model: string;
  year: number;
  seats: number;
  transmission: string;
  fuelType: string;
  currency: string;
  dailyPriceMinor: number;
  hubId: string;
  hubName: string;
  hubCity: string;
  hubCountryCode: string;
  ownerDisplayName: string;
  ownerAccountType: string;
  coverPhotoId: string | null;
  ratingAverage: number | null;
  ratingCount: number;
};

export async function getFeed(filters: {
  city?: string;
  countryCode?: string;
  limit: number;
  offset: number;
}): Promise<{ items: FeedItem[]; total: number }> {
  const scoring = [filters.city ?? null, filters.countryCode ?? null];

  const total = await pool.query<{ count: number }>(
    `${FEED_SQL} SELECT count(*)::int AS count FROM ranked WHERE rn <= ${FEED_PER_OWNER}`,
    scoring,
  );
  const rows = await pool.query<FeedRow>(
    `${FEED_SQL}
     SELECT * FROM ranked WHERE rn <= ${FEED_PER_OWNER}
     ORDER BY score DESC, "createdAt" DESC
     LIMIT $3 OFFSET $4`,
    [...scoring, filters.limit, filters.offset],
  );

  const items: FeedItem[] = rows.rows.map((row) => ({
    promotionId: row.promotionId,
    headline: row.headline,
    body: row.body,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    car: {
      id: row.carId,
      make: row.make,
      model: row.model,
      year: row.year,
      seats: row.seats,
      transmission: row.transmission,
      fuelType: row.fuelType,
      currency: row.currency,
      dailyPriceMinor: row.dailyPriceMinor,
      coverPhotoId: row.coverPhotoId,
    },
    hub: {
      id: row.hubId,
      name: row.hubName,
      city: row.hubCity,
      countryCode: row.hubCountryCode,
    },
    owner: { displayName: row.ownerDisplayName, accountType: row.ownerAccountType },
    rating: { average: row.ratingAverage, count: row.ratingCount },
  }));
  return { items, total: total.rows[0]?.count ?? 0 };
}

// File: backend/src/promotions/repository.ts
// END OF FILE