// Project: Via Nostra
// File: backend/src/cars/search.ts
// Purpose: The public search of live cars, including search by pick-up and return
//          dates: only cars that are free on those dates (no clashing booking and no
//          dates blocked by the owner) and that allow that many days are returned, each
//          with the price for the whole period (each day priced by its own date with the
//          car's weekend price, then the long-rental discount when the rental is long
//          enough, and the percentage that was applied). Only cars from verified owners that
//          passed the hub inspection appear.

import { daysBetween } from '../bookings/rules.js';
import { pool } from '../db.js';
import { grossRentalMinor, tierPercent } from '../pricing/tiers.js';
import type { AccountType } from '../users/repository.js';
import type { CarListing, SearchFilters } from './repository.js';

export type DateSearchFilters = SearchFilters & { startDate?: string; endDate?: string };

export type SearchPricing = {
  days: number;
  subtotalMinor: number;
  depositMinor: number;
  totalMinor: number;
};

export type SearchedCar = CarListing & {
  pricing?: SearchPricing;
  // The car's long-rental discounts and weekend price, and the long-rental discount that
  // applies to the dates searched.
  weeklyDiscountPercent: number;
  monthlyDiscountPercent: number;
  weekendPercent: number;
  longStayPercent?: number;
};

type ListingRow = Omit<CarListing, 'hub' | 'owner'> & {
  hubId: string;
  hubName: string;
  hubCity: string;
  hubCountryCode: string;
  ownerDisplayName: string;
  ownerAccountType: AccountType;
  weeklyDiscountPercent: number;
  monthlyDiscountPercent: number;
  weekendPercent: number;
};

const LISTING_COLUMNS = `
  c.id, c.make, c.model, c.year, c.color, c.seats, c.transmission,
  c.fuel_type AS "fuelType", c.description, c.currency,
  c.daily_price_minor AS "dailyPriceMinor", c.deposit_minor AS "depositMinor",
  c.min_rental_days AS "minRentalDays", c.max_rental_days AS "maxRentalDays",
  c.live_at AS "liveAt",
  c.weekly_discount_percent::int AS "weeklyDiscountPercent",
  c.monthly_discount_percent::int AS "monthlyDiscountPercent",
  c.weekend_adjust_percent::int AS "weekendPercent",
  h.id AS "hubId", h.name AS "hubName", h.city AS "hubCity", h.country_code AS "hubCountryCode",
  COALESCE(u.company_name, split_part(u.full_name, ' ', 1)) AS "ownerDisplayName",
  u.account_type AS "ownerAccountType",
  (SELECT p.id FROM car_photos p
   WHERE p.car_id = c.id AND p.kind = 'listing'
   ORDER BY p.position, p.created_at LIMIT 1) AS "coverPhotoId"
`;

const LISTING_FROM = `
  FROM cars c
  JOIN hubs h ON h.id = c.hub_id
  JOIN users u ON u.id = c.owner_id
`;

const LISTING_VISIBLE = `
  c.status = 'live' AND h.is_active = true
  AND u.is_active = true AND u.verification_status = 'verified'
`;

const SORT_SQL: Record<SearchFilters['sort'], string> = {
  newest: 'c.live_at DESC NULLS LAST, c.id',
  price_asc: 'c.daily_price_minor ASC, c.live_at DESC NULLS LAST, c.id',
  price_desc: 'c.daily_price_minor DESC, c.live_at DESC NULLS LAST, c.id',
};

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function toListing(row: ListingRow): CarListing {
  const {
    hubId,
    hubName,
    hubCity,
    hubCountryCode,
    ownerDisplayName,
    ownerAccountType,
    weeklyDiscountPercent: _weekly,
    monthlyDiscountPercent: _monthly,
    weekendPercent: _weekend,
    ...car
  } = row;
  return {
    ...car,
    hub: { id: hubId, name: hubName, city: hubCity, countryCode: hubCountryCode },
    owner: { displayName: ownerDisplayName, accountType: ownerAccountType },
  };
}

export async function searchCars(
  filters: DateSearchFilters,
): Promise<{ items: SearchedCar[]; total: number }> {
  const conditions = [LISTING_VISIBLE];
  const params: unknown[] = [];

  if (filters.city) {
    params.push(filters.city);
    conditions.push(`lower(h.city) = lower($${params.length})`);
  }
  if (filters.countryCode) {
    params.push(filters.countryCode);
    conditions.push(`h.country_code = $${params.length}`);
  }
  if (filters.make) {
    params.push(`%${escapeLike(filters.make)}%`);
    conditions.push(`c.make ILIKE $${params.length}`);
  }
  if (filters.minDailyPriceMinor !== undefined) {
    params.push(filters.minDailyPriceMinor);
    conditions.push(`c.daily_price_minor >= $${params.length}`);
  }
  if (filters.maxDailyPriceMinor !== undefined) {
    params.push(filters.maxDailyPriceMinor);
    conditions.push(`c.daily_price_minor <= $${params.length}`);
  }
  if (filters.transmission) {
    params.push(filters.transmission);
    conditions.push(`c.transmission = $${params.length}`);
  }
  if (filters.fuelType) {
    params.push(filters.fuelType);
    conditions.push(`c.fuel_type = $${params.length}`);
  }
  if (filters.minSeats !== undefined) {
    params.push(filters.minSeats);
    conditions.push(`c.seats >= $${params.length}`);
  }

  // Dates: the car must allow that many days, have no overlapping booking, and no dates
  // the owner blocked. A booking blocks the car once it is paid, or while its payment
  // window is still open.
  let days: number | null = null;
  if (filters.startDate && filters.endDate) {
    days = daysBetween(filters.startDate, filters.endDate);
    params.push(filters.startDate);
    const start = params.length;
    params.push(filters.endDate);
    const end = params.length;
    conditions.push(`(($${end}::date - $${start}::date) BETWEEN c.min_rental_days AND c.max_rental_days)`);
    conditions.push(`NOT EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.car_id = c.id
        AND b.start_date < $${end}::date AND $${start}::date < b.end_date
        AND (b.status IN ('confirmed', 'handed_over', 'in_progress')
             OR (b.status = 'pending_payment' AND b.expires_at > now()))
    )`);
    conditions.push(`NOT EXISTS (
      SELECT 1 FROM car_blocks k
      WHERE k.car_id = c.id
        AND k.start_date < $${end}::date AND $${start}::date < k.end_date
    )`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const total = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count ${LISTING_FROM} ${where}`,
    params,
  );

  params.push(filters.limit, filters.offset);
  const rows = await pool.query<ListingRow>(
    `SELECT ${LISTING_COLUMNS} ${LISTING_FROM} ${where}
     ORDER BY ${SORT_SQL[filters.sort]}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  const items: SearchedCar[] = rows.rows.map((row) => {
    const car = toListing(row);
    const tiers = { weeklyPercent: row.weeklyDiscountPercent, monthlyPercent: row.monthlyDiscountPercent };
    const base = {
      ...car,
      weeklyDiscountPercent: row.weeklyDiscountPercent,
      monthlyDiscountPercent: row.monthlyDiscountPercent,
      weekendPercent: row.weekendPercent,
    };
    if (days === null || !filters.startDate) {
      return base;
    }
    // The same price as a booking would get: each day by its own date, then the discount for a
    // long rental, in whole units.
    const { grossMinor } = grossRentalMinor(car.dailyPriceMinor, days, filters.startDate, row.weekendPercent);
    const percent = tierPercent(days, tiers);
    const subtotalMinor = grossMinor - Math.floor((grossMinor * percent) / 10_000) * 100;
    return {
      ...base,
      ...(percent > 0 ? { longStayPercent: percent } : {}),
      pricing: {
        days,
        subtotalMinor,
        depositMinor: car.depositMinor,
        totalMinor: subtotalMinor + car.depositMinor,
      },
    };
  });
  return { items, total: total.rows[0]?.count ?? 0 };
}

// File: backend/src/cars/search.ts
// END OF FILE