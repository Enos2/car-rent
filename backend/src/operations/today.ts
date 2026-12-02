// Project: Via Nostra
// File: backend/src/operations/today.ts
// Purpose: The "today board" for hub staff: for each hub the person works at, the cars
//          to hand over today and tomorrow, late pick-ups, returns due today and
//          tomorrow, overdue cars, and cars waiting for their hub inspection. Super
//          admins see every hub; everyone else only the hubs they are assigned to.

import { pool } from '../db.js';
import type { User } from '../users/repository.js';

export type TodayBooking = {
  id: string;
  status: string;
  car: string;
  plateNumber: string;
  renterName: string;
  renterPhone: string | null;
  startDate: string;
  endDate: string;
};

export type WaitingCar = {
  id: string;
  car: string;
  plateNumber: string;
  ownerName: string;
  approvedAt: Date | null;
};

export type HubBoard = {
  id: string;
  name: string;
  city: string;
  pickups: { late: TodayBooking[]; today: TodayBooking[]; tomorrow: TodayBooking[] };
  returns: { overdue: TodayBooking[]; today: TodayBooking[]; tomorrow: TodayBooking[] };
  inspections: WaitingCar[];
};

export type TodayBoard = { today: string; hubs: HubBoard[] };

type BucketRow = TodayBooking & { hubId: string; bucket: string };
type WaitingRow = WaitingCar & { hubId: string };

async function scopedHubs(
  account: User,
  hubId: string | undefined,
): Promise<Array<{ id: string; name: string; city: string }>> {
  const result = await pool.query<{ id: string; name: string; city: string }>(
    `SELECT h.id, h.name, h.city FROM hubs h
     WHERE h.is_active = true
       AND ($1::boolean OR EXISTS (
         SELECT 1 FROM hub_staff s WHERE s.hub_id = h.id AND s.user_id = $2))
       AND ($3::uuid IS NULL OR h.id = $3::uuid)
     ORDER BY h.country_code, h.city, h.name`,
    [account.roles.includes('super_admin'), account.id, hubId ?? null],
  );
  return result.rows;
}

export async function getTodayBoard(account: User, hubId?: string): Promise<TodayBoard> {
  const hubs = await scopedHubs(account, hubId);
  const todayResult = await pool.query<{ today: string }>(
    `SELECT to_char(current_date, 'YYYY-MM-DD') AS today`,
  );
  const today = todayResult.rows[0]?.today ?? '';
  if (hubs.length === 0) {
    return { today, hubs: [] };
  }
  const ids = hubs.map((hub) => hub.id);

  const [due, waiting] = await Promise.all([
    pool.query<BucketRow>(
      `WITH due AS (
         SELECT b.hub_id AS "hubId", b.id, b.status::text AS status,
                c.make || ' ' || c.model AS car, c.plate_number AS "plateNumber",
                ru.full_name AS "renterName", ru.phone AS "renterPhone",
                to_char(b.start_date, 'YYYY-MM-DD') AS "startDate",
                to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
                CASE
                  WHEN b.status = 'confirmed' AND b.start_date < current_date THEN 'late_pickup'
                  WHEN b.status = 'confirmed' AND b.start_date = current_date THEN 'pickup_today'
                  WHEN b.status = 'confirmed' AND b.start_date = current_date + 1 THEN 'pickup_tomorrow'
                  WHEN b.status IN ('handed_over', 'in_progress') AND b.end_date < current_date THEN 'overdue'
                  WHEN b.status IN ('handed_over', 'in_progress') AND b.end_date = current_date THEN 'return_today'
                  WHEN b.status IN ('handed_over', 'in_progress') AND b.end_date = current_date + 1 THEN 'return_tomorrow'
                END AS bucket
         FROM bookings b
         JOIN cars c ON c.id = b.car_id
         JOIN users ru ON ru.id = b.renter_id
         WHERE b.hub_id = ANY($1::uuid[])
           AND b.status IN ('confirmed', 'handed_over', 'in_progress')
       )
       SELECT * FROM due WHERE bucket IS NOT NULL
       ORDER BY CASE WHEN bucket IN ('overdue', 'return_today', 'return_tomorrow')
                     THEN "endDate" ELSE "startDate" END, "plateNumber"
       LIMIT 1000`,
      [ids],
    ),
    pool.query<WaitingRow>(
      `SELECT c.id, c.hub_id AS "hubId", c.make || ' ' || c.model AS car,
              c.plate_number AS "plateNumber",
              COALESCE(u.company_name, u.full_name) AS "ownerName", c.approved_at AS "approvedAt"
       FROM cars c JOIN users u ON u.id = c.owner_id
       WHERE c.status = 'awaiting_dropoff' AND c.hub_id = ANY($1::uuid[])
       ORDER BY c.approved_at, c.plate_number LIMIT 500`,
      [ids],
    ),
  ]);

  const boards = new Map<string, HubBoard>(
    hubs.map((hub) => [
      hub.id,
      {
        id: hub.id,
        name: hub.name,
        city: hub.city,
        pickups: { late: [], today: [], tomorrow: [] },
        returns: { overdue: [], today: [], tomorrow: [] },
        inspections: [],
      },
    ]),
  );

  for (const { hubId: rowHub, bucket, ...booking } of due.rows) {
    const board = boards.get(rowHub);
    if (!board) {
      continue;
    }
    switch (bucket) {
      case 'late_pickup':
        board.pickups.late.push(booking);
        break;
      case 'pickup_today':
        board.pickups.today.push(booking);
        break;
      case 'pickup_tomorrow':
        board.pickups.tomorrow.push(booking);
        break;
      case 'overdue':
        board.returns.overdue.push(booking);
        break;
      case 'return_today':
        board.returns.today.push(booking);
        break;
      case 'return_tomorrow':
        board.returns.tomorrow.push(booking);
        break;
      default:
        break;
    }
  }
  for (const { hubId: rowHub, ...car } of waiting.rows) {
    boards.get(rowHub)?.inspections.push(car);
  }

  return { today, hubs: [...boards.values()] };
}

// File: backend/src/operations/today.ts
// END OF FILE