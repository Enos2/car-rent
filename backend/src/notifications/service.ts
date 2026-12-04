// Project: Via Nostra
// File: backend/src/notifications/service.ts
// Purpose: Creates notifications. notify() saves one in the app, emails it when the
//          person wants that, and pushes it to their phones. notifyFromAudit() turns
//          important staff actions (recorded in the audit log) into notifications for
//          the people affected, so the staff code does not need to know about them. A
//          notification can never make the action that caused it fail.

import type { AuditEntry } from '../audit/audit.js';
import { pool } from '../db.js';
import { pushNotification } from '../push/service.js';
import { emailNotification } from './email.js';

export type NotificationInput = {
  userId: string;
  kind: string;
  title: string;
  body: string;
  link?: string | null;
};

export async function notifyMany(inputs: NotificationInput[]): Promise<void> {
  for (const input of inputs) {
    try {
      await pool.query(
        `INSERT INTO notifications (user_id, kind, title, body, link)
         VALUES ($1, $2, $3, $4, $5)`,
        [input.userId, input.kind, input.title.slice(0, 120), input.body.slice(0, 500), input.link ?? null],
      );
    } catch (error) {
      console.error('Could not save a notification:', error);
      continue;
    }
    try {
      await emailNotification(input);
    } catch (error) {
      console.error('Could not email a notification:', error);
    }
    try {
      await pushNotification(input);
    } catch (error) {
      console.error('Could not push a notification:', error);
    }
  }
}

export function notify(input: NotificationInput): Promise<void> {
  return notifyMany([input]);
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function findCar(carId: string): Promise<{ ownerId: string; name: string } | null> {
  const result = await pool.query<{ ownerId: string; name: string }>(
    `SELECT owner_id AS "ownerId", year::text || ' ' || make || ' ' || model AS name
     FROM cars WHERE id = $1`,
    [carId],
  );
  return result.rows[0] ?? null;
}

async function findBooking(
  bookingId: string,
): Promise<{ renterId: string; ownerId: string; car: string } | null> {
  const result = await pool.query<{ renterId: string; ownerId: string; car: string }>(
    `SELECT b.renter_id AS "renterId", b.owner_id AS "ownerId", c.make || ' ' || c.model AS car
     FROM bookings b JOIN cars c ON c.id = b.car_id WHERE b.id = $1`,
    [bookingId],
  );
  return result.rows[0] ?? null;
}

async function fromAudit(entry: AuditEntry): Promise<void> {
  const meta = entry.metadata ?? {};
  const id = entry.entityId ?? '';

  switch (entry.action) {
    case 'verification.approved': {
      const userId = asText(meta.userId);
      if (userId) {
        await notify({
          userId,
          kind: 'verification',
          title: 'You are verified',
          body: 'Your identity was approved. You can now rent and list cars.',
          link: '/verify',
        });
      }
      break;
    }
    case 'verification.rejected': {
      const userId = asText(meta.userId);
      if (userId) {
        await notify({
          userId,
          kind: 'verification',
          title: 'Verification needs changes',
          body: `${asText(meta.reason)}. Please upload your documents again.`,
          link: '/verify',
        });
      }
      break;
    }
    case 'car.documents.approved':
    case 'car.documents.rejected':
    case 'car.inspection.passed':
    case 'car.inspection.failed':
    case 'car.suspended':
    case 'car.reinstated': {
      const car = await findCar(id);
      if (!car) {
        break;
      }
      const texts: Record<string, { title: string; body: string }> = {
        'car.documents.approved': {
          title: 'Car documents approved',
          body: `${car.name}: please bring the car to the hub for its inspection.`,
        },
        'car.documents.rejected': {
          title: 'Car sent back for changes',
          body: `${car.name}: ${asText(meta.reason)}`,
        },
        'car.inspection.passed': {
          title: 'Your car is live',
          body: `${car.name} passed the hub inspection and can now be booked.`,
        },
        'car.inspection.failed': {
          title: 'Car inspection failed',
          body: `${car.name} did not pass the hub inspection. Open the car to read why.`,
        },
        'car.suspended': {
          title: 'Your car was suspended',
          body: `${car.name}: ${asText(meta.reason)}`,
        },
        'car.reinstated': {
          title: 'Your car is live again',
          body: `${car.name} was reinstated.`,
        },
      };
      const text = texts[entry.action];
      if (text) {
        await notify({ userId: car.ownerId, kind: 'car', ...text, link: `/owner/cars/${id}` });
      }
      break;
    }
    case 'booking.handed_over': {
      const booking = await findBooking(id);
      if (booking) {
        await notify({
          userId: booking.renterId,
          kind: 'booking',
          title: 'Please confirm you have the car',
          body: `The hub handed you the ${booking.car}. Confirm receipt in the app.`,
          link: `/bookings/${id}`,
        });
      }
      break;
    }
    case 'booking.returned': {
      const booking = await findBooking(id);
      if (booking) {
        await notifyMany([
          {
            userId: booking.renterId,
            kind: 'booking',
            title: 'Car returned',
            body: `The ${booking.car} was received back and your deposit was settled. Please rate your rental.`,
            link: `/bookings/${id}`,
          },
          {
            userId: booking.ownerId,
            kind: 'booking',
            title: 'Your car is back',
            body: `The ${booking.car} was returned to the hub. You can now rate the renter.`,
            link: '/owner/bookings',
          },
        ]);
      }
      break;
    }
    case 'booking.cancelled_by_staff': {
      const booking = await findBooking(id);
      if (booking) {
        const reason = asText(meta.reason);
        await notifyMany([
          {
            userId: booking.renterId,
            kind: 'booking',
            title: 'Your booking was cancelled',
            body: `${booking.car}: ${reason}. You are refunded in full.`,
            link: `/bookings/${id}`,
          },
          {
            userId: booking.ownerId,
            kind: 'booking',
            title: 'A booking was cancelled',
            body: `${booking.car}: ${reason}`,
            link: '/owner/bookings',
          },
        ]);
      }
      break;
    }
    case 'payout.paid':
    case 'payout.rejected': {
      const ownerId = asText(meta.ownerId);
      if (ownerId) {
        const paid = entry.action === 'payout.paid';
        await notify({
          userId: ownerId,
          kind: 'payout',
          title: paid ? 'Your payout was paid' : 'Your payout was rejected',
          body: paid
            ? 'Our finance team marked your payout as paid.'
            : `${asText(meta.reason)}. The money is back in your balance.`,
          link: '/owner/payouts',
        });
      }
      break;
    }
    case 'report.resolved':
    case 'report.dismissed': {
      const found = await pool.query<{ reporterId: string }>(
        `SELECT reporter_id AS "reporterId" FROM reports WHERE id = $1`,
        [id],
      );
      const reporterId = found.rows[0]?.reporterId;
      if (reporterId) {
        await notify({
          userId: reporterId,
          kind: 'report',
          title: 'Your report was reviewed',
          body: 'Thank you for helping keep Via Nostra safe. Our team looked at your report.',
          link: '/notifications',
        });
      }
      break;
    }
    default:
      break;
  }
}

export async function notifyFromAudit(entry: AuditEntry): Promise<void> {
  try {
    await fromAudit(entry);
  } catch (error) {
    console.error('Could not create notifications for an audit entry:', error);
  }
}

// File: backend/src/notifications/service.ts
// END OF FILE