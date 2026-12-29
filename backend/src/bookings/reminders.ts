// Project: Via Nostra
// File: backend/src/bookings/reminders.ts
// Purpose: Sends the booking reminders: a pick-up reminder the day before (or the day
//          of) a rental, a return reminder the day before the end, and an overdue
//          alert to the renter, the owner and the hub's staff when a car has not come
//          back. The return reminder and the overdue alert tell the renter what a late day
//          costs. Each reminder is claimed in the database first, so it is sent only
//          once, even if several servers run this at the same time. Reminders to the renter
//          give the hub's phone number when it has one.

import { pool } from '../db.js';
import { lateFeePerDayMinor } from '../late/fees.js';
import { notifyMany } from '../notifications/service.js';
import type { NotificationInput } from '../notifications/service.js';

type Claimed = {
  id: string;
  renterId: string;
  ownerId: string;
  hubId: string;
  car: string;
  hubName: string;
  hubAddress: string;
  openingHours: string | null;
  contactPhone: string | null;
  startDate: string;
  endDate: string;
  dailyPriceMinor: number;
  currency: string;
};

export type ReminderCounts = { pickup: number; returns: number; overdue: number };

const RETURNING = `
  b.id, b.renter_id AS "renterId", b.owner_id AS "ownerId", b.hub_id AS "hubId",
  c.make || ' ' || c.model AS car, h.name AS "hubName", h.address AS "hubAddress",
  h.opening_hours AS "openingHours", h.contact_phone AS "contactPhone",
  to_char(b.start_date, 'YYYY-MM-DD') AS "startDate",
  to_char(b.end_date, 'YYYY-MM-DD') AS "endDate",
  b.daily_price_minor AS "dailyPriceMinor", b.currency
`;

// Marks the matching bookings as reminded and returns them. A booking can be claimed
// only once per marker column.
async function claim(markerColumn: string, condition: string): Promise<Claimed[]> {
  const result = await pool.query<Claimed>(
    `UPDATE bookings b SET ${markerColumn} = now()
     FROM cars c, hubs h
     WHERE c.id = b.car_id AND h.id = b.hub_id AND ${condition}
     RETURNING ${RETURNING}`,
  );
  return result.rows;
}

function hours(value: string | null): string {
  return value ? ` (open ${value})` : '';
}

function callHub(value: string | null): string {
  return value ? ` Questions? Call the hub on ${value}.` : '';
}

// "A late fee of 75.00 USD a day is kept from your deposit.", or nothing when late fees are off.
function lateFeeSentence(booking: Claimed): string {
  const perDay = lateFeePerDayMinor(booking.dailyPriceMinor);
  return perDay > 0
    ? ` A late fee of ${(perDay / 100).toFixed(2)} ${booking.currency.trim()} a day is kept from your deposit.`
    : '';
}

export async function runBookingReminders(): Promise<ReminderCounts> {
  const pickup = await claim(
    'pickup_reminder_sent_at',
    `b.status = 'confirmed' AND b.pickup_reminder_sent_at IS NULL
     AND b.start_date BETWEEN current_date AND current_date + 1`,
  );
  const returns = await claim(
    'return_reminder_sent_at',
    `b.status = 'in_progress' AND b.return_reminder_sent_at IS NULL
     AND b.end_date BETWEEN current_date AND current_date + 1`,
  );
  const overdue = await claim(
    'overdue_notified_at',
    `b.status IN ('handed_over', 'in_progress') AND b.overdue_notified_at IS NULL
     AND b.end_date < current_date`,
  );

  const notes: NotificationInput[] = [];

  for (const booking of pickup) {
    notes.push(
      {
        userId: booking.renterId,
        kind: 'booking',
        title: 'Pick-up reminder',
        body: `Your ${booking.car} is ready to collect on ${booking.startDate} at ${booking.hubName}, ${booking.hubAddress}${hours(booking.openingHours)}. Bring your ID.${callHub(booking.contactPhone)}`,
        link: `/bookings/${booking.id}`,
      },
      {
        userId: booking.ownerId,
        kind: 'booking',
        title: 'Your car is being collected',
        body: `The ${booking.car} will be collected from ${booking.hubName} on ${booking.startDate}.`,
        link: '/owner/bookings',
      },
    );
  }

  for (const booking of returns) {
    notes.push({
      userId: booking.renterId,
      kind: 'booking',
      title: 'Return reminder',
      body: `Please return the ${booking.car} to ${booking.hubName}, ${booking.hubAddress}${hours(booking.openingHours)} by ${booking.endDate}. Late returns may be charged.${lateFeeSentence(booking)} Need more time? You can extend your rental from the booking page.${callHub(booking.contactPhone)}`,
      link: `/bookings/${booking.id}`,
    });
  }

  if (overdue.length > 0) {
    const staff = await pool.query<{ hubId: string; userId: string }>(
      `SELECT hub_id AS "hubId", user_id AS "userId" FROM hub_staff WHERE hub_id = ANY($1::uuid[])`,
      [[...new Set(overdue.map((booking) => booking.hubId))]],
    );
    for (const booking of overdue) {
      notes.push(
        {
          userId: booking.renterId,
          kind: 'booking',
          title: 'Your rental has ended',
          body: `The rental of the ${booking.car} ended on ${booking.endDate}. Please return it to ${booking.hubName} as soon as possible. Late returns may be charged.${lateFeeSentence(booking)} If you need the car longer, you can extend your rental from the booking page.${callHub(booking.contactPhone)}`,
          link: `/bookings/${booking.id}`,
        },
        {
          userId: booking.ownerId,
          kind: 'booking',
          title: 'Car not returned yet',
          body: `The ${booking.car} was due back on ${booking.endDate}. We have reminded the renter. A late fee is taken from the renter's deposit for you when the car comes back.`,
          link: '/owner/bookings',
        },
      );
      for (const member of staff.rows.filter((entry) => entry.hubId === booking.hubId)) {
        notes.push({
          userId: member.userId,
          kind: 'booking',
          title: 'Overdue return',
          body: `The ${booking.car} was due back on ${booking.endDate} and has not been returned to ${booking.hubName}.`,
          link: `/admin/bookings/${booking.id}`,
        });
      }
    }
  }

  await notifyMany(notes);
  return { pickup: pickup.length, returns: returns.length, overdue: overdue.length };
}

// File: backend/src/bookings/reminders.ts
// END OF FILE