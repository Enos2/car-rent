// Project: Via Nostra
// File: backend/src/insurance/watch.ts
// Purpose: Watches the insurance of live cars. It warns the owner 30, 14, 7, 3 and 1 days
//          before the insurance ends (each warning once, and not when a renewal is
//          already waiting for review), and on the day it ends it pauses the car so it
//          cannot be booked, telling the owner how many paid bookings are waiting. It also
//          tells the resume route whether an owner may put a paused car back live.
//          Dates are Nairobi dates.

import { recordAudit } from '../audit/audit.js';
import { pool } from '../db.js';
import { notify } from '../notifications/service.js';

// The days before the insurance ends when the owner is warned.
const THRESHOLDS = [1, 3, 7, 14, 30] as const;

// Which warning applies with this many days left: the smallest threshold that has not
// passed yet, or null when it is too early (more than 30 days) or already over.
export function warningThreshold(daysLeft: number): number | null {
  if (!Number.isInteger(daysLeft) || daysLeft < 1) {
    return null;
  }
  return THRESHOLDS.find((threshold) => daysLeft <= threshold) ?? null;
}

const NAIROBI_TODAY = `(now() AT TIME ZONE 'Africa/Nairobi')::date`;

function when(daysLeft: number): string {
  return daysLeft === 1 ? 'tomorrow' : `in ${daysLeft} days`;
}

export async function runInsuranceWatch(): Promise<{ warned: number; paused: number }> {
  let warned = 0;
  let paused = 0;

  // 1. Warnings, once each, for live cars whose insurance ends within 30 days.
  const soon = await pool.query<{
    id: string;
    ownerId: string;
    make: string;
    model: string;
    plate: string;
    expiresOn: string;
    daysLeft: number;
  }>(
    `SELECT c.id, c.owner_id AS "ownerId", c.make, c.model, c.plate_number AS plate,
            to_char(d.expires_on, 'YYYY-MM-DD') AS "expiresOn",
            (d.expires_on - ${NAIROBI_TODAY})::int AS "daysLeft"
     FROM cars c
     JOIN car_documents d ON d.car_id = c.id AND d.doc_type = 'insurance'
     WHERE c.status = 'live' AND d.expires_on IS NOT NULL
       AND d.expires_on - ${NAIROBI_TODAY} BETWEEN 1 AND 30
       AND NOT EXISTS (SELECT 1 FROM insurance_renewals r WHERE r.car_id = c.id AND r.status = 'pending')`,
  );
  for (const car of soon.rows) {
    const threshold = warningThreshold(car.daysLeft);
    if (threshold === null) {
      continue;
    }
    const inserted = await pool.query(
      `INSERT INTO insurance_warnings (car_id, expires_on, threshold) VALUES ($1, $2::date, $3)
       ON CONFLICT DO NOTHING RETURNING 1`,
      [car.id, car.expiresOn, threshold],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      continue;
    }
    await notify({
      userId: car.ownerId,
      kind: 'car',
      title: 'The insurance of your car ends soon',
      body: `${car.make} ${car.model} (${car.plate}): the insurance ends on ${car.expiresOn}, ${when(car.daysLeft)}. Upload the renewed policy now. A hub manager has to check it, so do not wait for the last day: on ${car.expiresOn} the car is paused automatically and cannot be booked.`,
      link: `/owner/cars/${car.id}/insurance`,
    });
    warned += 1;
  }

  // 2. Pause the live cars whose insurance has ended.
  const expired = await pool.query<{
    id: string;
    ownerId: string;
    make: string;
    model: string;
    plate: string;
    expiresOn: string;
  }>(
    `UPDATE cars c SET status = 'paused', insurance_paused = true, updated_at = now()
     FROM car_documents d
     WHERE d.car_id = c.id AND d.doc_type = 'insurance' AND c.status = 'live'
       AND d.expires_on IS NOT NULL AND d.expires_on <= ${NAIROBI_TODAY}
     RETURNING c.id, c.owner_id AS "ownerId", c.make, c.model, c.plate_number AS plate,
               to_char(d.expires_on, 'YYYY-MM-DD') AS "expiresOn"`,
  );
  for (const car of expired.rows) {
    const waiting = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM bookings
       WHERE car_id = $1 AND status = 'confirmed' AND start_date >= ${NAIROBI_TODAY}`,
      [car.id],
    );
    const count = waiting.rows[0]?.count ?? 0;
    await notify({
      userId: car.ownerId,
      kind: 'car',
      title: 'Your car was paused: its insurance ended',
      body: `${car.make} ${car.model} (${car.plate}): the insurance ended on ${car.expiresOn}, so the car is paused and cannot be booked.${count > 0 ? ` ${count} paid ${count === 1 ? 'booking is' : 'bookings are'} waiting for it, so renew right away.` : ''} Upload the renewed policy, and the car goes live again once our team has checked it.`,
      link: `/owner/cars/${car.id}/insurance`,
    });
    await recordAudit({
      actorId: null,
      action: 'car.paused_insurance_expired',
      entityType: 'car',
      entityId: car.id,
      metadata: { expiresOn: car.expiresOn, paidBookingsWaiting: count },
    });
    paused += 1;
  }

  return { warned, paused };
}

// Why an owner may not resume this paused car right now, or null when they may. A car whose
// insurance has ended (or is missing) stays paused until a renewal is approved.
export async function resumeBlockedReason(carId: string, ownerId: string): Promise<string | null> {
  const found = await pool.query<{ status: string; expiresOn: string | null; expired: boolean }>(
    `SELECT c.status::text AS status, to_char(d.expires_on, 'YYYY-MM-DD') AS "expiresOn",
            (d.expires_on IS NULL OR d.expires_on <= ${NAIROBI_TODAY}) AS expired
     FROM cars c LEFT JOIN car_documents d ON d.car_id = c.id AND d.doc_type = 'insurance'
     WHERE c.id = $1 AND c.owner_id = $2`,
    [carId, ownerId],
  );
  const row = found.rows[0];
  if (!row || row.status !== 'paused' || !row.expired) {
    return null;
  }
  return row.expiresOn
    ? `The insurance of this car ended on ${row.expiresOn}. Upload the renewed policy on the car's insurance page. It goes live again once our team has checked it.`
    : 'This car has no valid insurance on file. Upload the policy on the car\'s insurance page.';
}

// File: backend/src/insurance/watch.ts
// END OF FILE