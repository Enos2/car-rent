// Project: Via Nostra
// File: backend/src/alerts/service.ts
// Purpose: The work behind availability alerts. isFreeNow says whether a car can be booked on some
//          dates right now (the car is live and visible, the length suits it, nobody holds or
//          has booked the dates, the owner has not blocked them). runAvailabilityAlerts looks at
//          every alert that is still waiting, and for each one whose dates are now free it marks
//          the alert (so the renter is told only once, even if several servers run this) and
//          sends one notification that opens the car with the dates filled in. It also removes
//          alerts whose dates have passed.

import { pool } from '../db.js';
import { nairobiToday } from '../late/fees.js';
import { notifyMany } from '../notifications/service.js';
import type { NotificationInput } from '../notifications/service.js';

// Whether a car can be booked for these dates right now.
export async function isFreeNow(carId: string, startDate: string, endDate: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1
     FROM cars c
     JOIN hubs h ON h.id = c.hub_id
     JOIN users u ON u.id = c.owner_id
     WHERE c.id = $1 AND c.status = 'live' AND h.is_active = true
       AND u.is_active = true AND u.verification_status = 'verified'
       AND ($3::date - $2::date) BETWEEN c.min_rental_days AND c.max_rental_days
       AND NOT EXISTS (
         SELECT 1 FROM bookings b
         WHERE b.car_id = c.id AND b.start_date < $3::date AND $2::date < b.end_date
           AND (b.status IN ('confirmed', 'handed_over', 'in_progress')
                OR (b.status = 'pending_payment' AND b.expires_at > now()))
       )
       AND NOT EXISTS (
         SELECT 1 FROM car_blocks k
         WHERE k.car_id = c.id AND k.start_date < $3::date AND $2::date < k.end_date
       )`,
    [carId, startDate, endDate],
  );
  return (result.rowCount ?? 0) > 0;
}

type Claimed = {
  id: string;
  userId: string;
  carId: string;
  startDate: string;
  endDate: string;
  make: string;
  model: string;
};

export type AlertCounts = { notified: number; removed: number };

export async function runAvailabilityAlerts(nowMs: number = Date.now()): Promise<AlertCounts> {
  const today = nairobiToday(nowMs);

  // Alerts whose pick-up day has passed are of no use any more.
  const removed = await pool.query(`DELETE FROM availability_alerts WHERE start_date < $1::date`, [today]);

  // Claim every waiting alert whose dates are free now. The claim and the check are one statement,
  // so an alert is claimed by exactly one run.
  const claimed = await pool.query<Claimed>(
    `UPDATE availability_alerts a SET notified_at = now()
     FROM cars c
     JOIN hubs h ON h.id = c.hub_id
     JOIN users u ON u.id = c.owner_id
     WHERE c.id = a.car_id AND a.notified_at IS NULL AND a.start_date >= $1::date
       AND c.status = 'live' AND h.is_active = true
       AND u.is_active = true AND u.verification_status = 'verified'
       AND (a.end_date - a.start_date) BETWEEN c.min_rental_days AND c.max_rental_days
       AND NOT EXISTS (
         SELECT 1 FROM bookings b
         WHERE b.car_id = a.car_id AND b.start_date < a.end_date AND a.start_date < b.end_date
           AND (b.status IN ('confirmed', 'handed_over', 'in_progress')
                OR (b.status = 'pending_payment' AND b.expires_at > now()))
       )
       AND NOT EXISTS (
         SELECT 1 FROM car_blocks k
         WHERE k.car_id = a.car_id AND k.start_date < a.end_date AND a.start_date < k.end_date
       )
     RETURNING a.id, a.user_id AS "userId", a.car_id AS "carId",
               to_char(a.start_date, 'YYYY-MM-DD') AS "startDate",
               to_char(a.end_date, 'YYYY-MM-DD') AS "endDate", c.make, c.model`,
    [today],
  );

  const notes: NotificationInput[] = claimed.rows.map((alert) => ({
    userId: alert.userId,
    kind: 'booking',
    title: 'The dates you wanted are free',
    body: `The ${alert.make} ${alert.model} is now free from ${alert.startDate} to ${alert.endDate}. Book it before someone else does.`,
    link: `/cars/${alert.carId}?start=${alert.startDate}&end=${alert.endDate}`,
  }));
  await notifyMany(notes);

  return { notified: claimed.rows.length, removed: removed.rowCount ?? 0 };
}

// File: backend/src/alerts/service.ts
// END OF FILE