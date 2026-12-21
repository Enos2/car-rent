// Project: Via Nostra
// File: backend/src/stuck/service.ts
// Purpose: Finds work that has been stuck for too long and tells the right people, once per item
//          and per level. A car waiting for review (a day, then three days), an approved car the
//          owner has not brought to the hub (three days to the owner, ten days to the owner and the
//          hub), a payment that needs checking (four hours, then a day), and a car that is three or
//          more days overdue (then a week). The same finders feed the staff "Stuck work" page.

import { pool } from '../db.js';
import { nairobiToday } from '../late/fees.js';
import { notifyMany } from '../notifications/service.js';
import type { NotificationInput } from '../notifications/service.js';

export const THRESHOLDS = {
  reviewHours: 24,
  reviewEscalateHours: 72,
  dropoffDays: 3,
  dropoffEscalateDays: 10,
  paymentHours: 4,
  paymentEscalateHours: 24,
  overdueDays: 3,
  overdueEscalateDays: 7,
};

export type WaitingCar = {
  id: string;
  make: string;
  model: string;
  plate: string;
  ownerId: string;
  hubId: string | null;
  hubName: string | null;
  hours: number;
};

export type PaymentToReview = {
  attemptId: string;
  bookingId: string;
  make: string;
  model: string;
  amountMinor: number;
  currency: string;
  hours: number;
};

export type OverdueReturn = {
  id: string;
  make: string;
  model: string;
  plate: string;
  hubId: string;
  hubName: string;
  renterName: string;
  lateDays: number;
};

// Cars sent for review that nobody has looked at for at least this many hours.
export async function carsWaitingReview(minHours: number): Promise<WaitingCar[]> {
  const result = await pool.query<WaitingCar>(
    `SELECT c.id, c.make, c.model, c.plate_number AS plate, c.owner_id AS "ownerId",
            c.hub_id AS "hubId", h.name AS "hubName",
            (EXTRACT(EPOCH FROM (now() - c.submitted_at)) / 3600)::float8 AS hours
     FROM cars c LEFT JOIN hubs h ON h.id = c.hub_id
     WHERE c.status = 'submitted' AND c.submitted_at IS NOT NULL
       AND c.submitted_at < now() - make_interval(hours => $1::int)
     ORDER BY c.submitted_at LIMIT 200`,
    [minHours],
  );
  return result.rows;
}

// Approved cars that the owner has not brought to the hub for at least this many days.
export async function carsAwaitingDropoff(minDays: number): Promise<WaitingCar[]> {
  const result = await pool.query<WaitingCar>(
    `SELECT c.id, c.make, c.model, c.plate_number AS plate, c.owner_id AS "ownerId",
            c.hub_id AS "hubId", h.name AS "hubName",
            (EXTRACT(EPOCH FROM (now() - c.approved_at)) / 3600)::float8 AS hours
     FROM cars c LEFT JOIN hubs h ON h.id = c.hub_id
     WHERE c.status = 'awaiting_dropoff' AND c.approved_at IS NOT NULL
       AND c.approved_at < now() - make_interval(days => $1::int)
     ORDER BY c.approved_at LIMIT 200`,
    [minDays],
  );
  return result.rows;
}

// Payments flagged for a person to check that have waited at least this many hours.
export async function paymentsNeedingReview(minHours: number): Promise<PaymentToReview[]> {
  const result = await pool.query<PaymentToReview>(
    `SELECT a.id AS "attemptId", a.booking_id AS "bookingId", c.make, c.model,
            a.amount_minor AS "amountMinor", a.currency,
            (EXTRACT(EPOCH FROM (now() - a.completed_at)) / 3600)::float8 AS hours
     FROM payment_attempts a
     JOIN bookings b ON b.id = a.booking_id
     JOIN cars c ON c.id = b.car_id
     WHERE a.status = 'needs_review' AND a.completed_at IS NOT NULL
       AND a.completed_at < now() - make_interval(hours => $1::int)
     ORDER BY a.completed_at LIMIT 200`,
    [minHours],
  );
  return result.rows.map((row) => ({ ...row, currency: row.currency.trim() }));
}

// Rentals the renter still has that were due back at least this many days ago.
export async function overdueReturns(minDays: number, nowMs: number = Date.now()): Promise<OverdueReturn[]> {
  const result = await pool.query<OverdueReturn>(
    `SELECT b.id, c.make, c.model, c.plate_number AS plate, b.hub_id AS "hubId", h.name AS "hubName",
            ru.full_name AS "renterName", ($1::date - b.end_date)::int AS "lateDays"
     FROM bookings b
     JOIN cars c ON c.id = b.car_id
     JOIN hubs h ON h.id = b.hub_id
     JOIN users ru ON ru.id = b.renter_id
     WHERE b.status = 'in_progress' AND b.end_date <= ($1::date - $2::int)
     ORDER BY b.end_date, b.id LIMIT 200`,
    [nairobiToday(nowMs), minDays],
  );
  return result.rows;
}

async function staffWithRoles(roles: string[]): Promise<string[]> {
  const result = await pool.query<{ id: string }>(
    `SELECT id FROM users WHERE is_active = true AND roles && $1::text[]`,
    [roles],
  );
  return result.rows.map((row) => row.id);
}

async function hubStaffByHub(hubIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (hubIds.length === 0) {
    return map;
  }
  const result = await pool.query<{ hubId: string; userId: string }>(
    `SELECT hs.hub_id AS "hubId", hs.user_id AS "userId"
     FROM hub_staff hs JOIN users u ON u.id = hs.user_id
     WHERE hs.hub_id = ANY($1::uuid[]) AND u.is_active = true`,
    [hubIds],
  );
  for (const row of result.rows) {
    map.set(row.hubId, [...(map.get(row.hubId) ?? []), row.userId]);
  }
  return map;
}

// Records that an alert was sent and tells which of the items are new: each item is claimed once.
async function claim(kind: string, level: number, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) {
    return new Set();
  }
  const result = await pool.query<{ entityId: string }>(
    `INSERT INTO stuck_alerts (kind, entity_id, level)
     SELECT $1, e, $2::smallint FROM unnest($3::uuid[]) AS e
     ON CONFLICT DO NOTHING
     RETURNING entity_id AS "entityId"`,
    [kind, level, ids],
  );
  return new Set(result.rows.map((row) => row.entityId));
}

export type StuckCounts = { carReview: number; carDropoff: number; paymentReview: number; overdueReturn: number };

export async function runStuckWatch(nowMs: number = Date.now()): Promise<StuckCounts> {
  const T = THRESHOLDS;
  const [review, dropoff, payments, overdue] = await Promise.all([
    carsWaitingReview(T.reviewHours),
    carsAwaitingDropoff(T.dropoffDays),
    paymentsNeedingReview(T.paymentHours),
    overdueReturns(T.overdueDays, nowMs),
  ]);
  const [admins, finance, support] = await Promise.all([
    staffWithRoles(['super_admin']),
    staffWithRoles(['finance_admin', 'super_admin']),
    staffWithRoles(['support_agent']),
  ]);
  const hubIds = [
    ...new Set([
      ...review.flatMap((car) => (car.hubId ? [car.hubId] : [])),
      ...dropoff.flatMap((car) => (car.hubId ? [car.hubId] : [])),
      ...overdue.map((item) => item.hubId),
    ]),
  ];
  const hubStaff = await hubStaffByHub(hubIds);

  const notes: NotificationInput[] = [];
  const counts: StuckCounts = { carReview: 0, carDropoff: 0, paymentReview: 0, overdueReturn: 0 };
  const tell = (recipients: Iterable<string>, note: Omit<NotificationInput, 'userId'>): void => {
    for (const userId of new Set(recipients)) {
      notes.push({ userId, ...note });
    }
  };

  // 1. Cars waiting for review: the hub's staff and the super admins, then the super admins alone.
  const firstReview = await claim('car_review', 1, review.map((car) => car.id));
  for (const car of review.filter((item) => firstReview.has(item.id))) {
    tell([...(car.hubId ? hubStaff.get(car.hubId) ?? [] : []), ...admins], {
      kind: 'car',
      title: 'A car has waited a day for review',
      body: `The ${car.make} ${car.model} (${car.plate}) was sent for review ${Math.floor(car.hours)} hours ago and nobody has looked at it yet.`,
      link: `/admin/cars/${car.id}`,
    });
  }
  counts.carReview += firstReview.size;
  const lateReview = review.filter((car) => car.hours >= T.reviewEscalateHours);
  const secondReview = await claim('car_review', 2, lateReview.map((car) => car.id));
  for (const car of lateReview.filter((item) => secondReview.has(item.id))) {
    tell(admins, {
      kind: 'car',
      title: 'A car has waited 3 days for review',
      body: `The ${car.make} ${car.model} (${car.plate}) has been waiting for review for ${Math.floor(car.hours / 24)} days. The owner is waiting.`,
      link: `/admin/cars/${car.id}`,
    });
  }
  counts.carReview += secondReview.size;

  // 2. Approved cars the owner has not brought in: the owner first, then the owner and the hub.
  const firstDropoff = await claim('car_dropoff', 1, dropoff.map((car) => car.id));
  for (const car of dropoff.filter((item) => firstDropoff.has(item.id))) {
    tell([car.ownerId], {
      kind: 'car',
      title: 'Bring your car to the hub',
      body: `Your ${car.make} ${car.model} was approved ${Math.floor(car.hours / 24)} days ago and is waiting for you to bring it to ${car.hubName ?? 'the hub'}. Renters can book it as soon as the hub has checked it.`,
      link: `/owner/cars/${car.id}`,
    });
  }
  counts.carDropoff += firstDropoff.size;
  const lateDropoff = dropoff.filter((car) => car.hours >= T.dropoffEscalateDays * 24);
  const secondDropoff = await claim('car_dropoff', 2, lateDropoff.map((car) => car.id));
  for (const car of lateDropoff.filter((item) => secondDropoff.has(item.id))) {
    tell([car.ownerId], {
      kind: 'car',
      title: 'Your car is still waiting at home',
      body: `Your ${car.make} ${car.model} was approved ${Math.floor(car.hours / 24)} days ago. It earns nothing until you bring it to ${car.hubName ?? 'the hub'}. Need help? Contact support.`,
      link: `/owner/cars/${car.id}`,
    });
    tell(car.hubId ? hubStaff.get(car.hubId) ?? [] : [], {
      kind: 'car',
      title: 'An approved car has not arrived',
      body: `The ${car.make} ${car.model} (${car.plate}) was approved ${Math.floor(car.hours / 24)} days ago, but the owner has not brought it to ${car.hubName ?? 'the hub'}.`,
      link: `/admin/cars/${car.id}`,
    });
  }
  counts.carDropoff += secondDropoff.size;

  // 3. Payments that need a person to check them: finance first, then the super admins.
  const firstPayment = await claim('payment_review', 1, payments.map((item) => item.attemptId));
  for (const item of payments.filter((entry) => firstPayment.has(entry.attemptId))) {
    tell(finance, {
      kind: 'payout',
      title: 'A payment still needs review',
      body: `A payment for the ${item.make} ${item.model} has waited ${Math.floor(item.hours)} hours for someone to check it with the payment provider.`,
      link: `/admin/bookings/${item.bookingId}`,
    });
  }
  counts.paymentReview += firstPayment.size;
  const latePayments = payments.filter((item) => item.hours >= T.paymentEscalateHours);
  const secondPayment = await claim('payment_review', 2, latePayments.map((item) => item.attemptId));
  for (const item of latePayments.filter((entry) => secondPayment.has(entry.attemptId))) {
    tell(admins, {
      kind: 'payout',
      title: 'A payment has needed review for a day',
      body: `A payment for the ${item.make} ${item.model} has waited ${Math.floor(item.hours)} hours for review. Someone may have paid and be waiting.`,
      link: `/admin/bookings/${item.bookingId}`,
    });
  }
  counts.paymentReview += secondPayment.size;

  // 4. Cars that are days overdue: the hub's staff, support and the super admins, then the super admins.
  const firstOverdue = await claim('overdue_return', 1, overdue.map((item) => item.id));
  for (const item of overdue.filter((entry) => firstOverdue.has(entry.id))) {
    tell([...(hubStaff.get(item.hubId) ?? []), ...support, ...admins], {
      kind: 'booking',
      title: 'A car is 3 or more days overdue',
      body: `The ${item.make} ${item.model} (${item.plate}) is ${item.lateDays} days late. ${item.renterName} still has it. Contact the renter.`,
      link: `/admin/bookings/${item.id}`,
    });
  }
  counts.overdueReturn += firstOverdue.size;
  const lateOverdue = overdue.filter((item) => item.lateDays >= T.overdueEscalateDays);
  const secondOverdue = await claim('overdue_return', 2, lateOverdue.map((item) => item.id));
  for (const item of lateOverdue.filter((entry) => secondOverdue.has(entry.id))) {
    tell(admins, {
      kind: 'booking',
      title: 'A car is a week overdue',
      body: `The ${item.make} ${item.model} (${item.plate}) is ${item.lateDays} days late and still not back. Consider contacting the renter's emergency details or the owner.`,
      link: `/admin/bookings/${item.id}`,
    });
  }
  counts.overdueReturn += secondOverdue.size;

  await notifyMany(notes);
  await pool.query(`DELETE FROM stuck_alerts WHERE created_at < now() - interval '90 days'`);
  return counts;
}

// File: backend/src/stuck/service.ts
// END OF FILE