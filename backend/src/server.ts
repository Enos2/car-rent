// Project: Via Nostra
// File: backend/src/server.ts
// Purpose: Starts the Via Nostra API: applies database migrations, then listens for
//          requests. Every 30 seconds it asks the payment provider about payments whose
//          confirmation never arrived, every minute it cancels unpaid bookings whose
//          payment window has passed, every 5 minutes it tells renters whose availability
//          alerts came true, every hour it sends the booking reminders, watches the cars'
//          insurance (warning owners and pausing cars whose insurance ended) and tells staff
//          and owners about work that has been stuck too long, and every day it removes old app
//          sessions and support messages resolved over a year ago. Shuts down cleanly when stopped.

import { runAvailabilityAlerts } from './alerts/service.js';
import { buildApp } from './app.js';
import { purgeOldSessions } from './auth/device-sessions.js';
import { expireStaleBookings } from './bookings/repository.js';
import { runBookingReminders } from './bookings/reminders.js';
import { config } from './config.js';
import { pool, runMigrations } from './db.js';
import { runInsuranceWatch } from './insurance/watch.js';
import { reconcilePendingPayments } from './payments/reconcile.js';
import { runStuckWatch } from './stuck/service.js';
import { purgeOldSupportMessages } from './support/retention.js';

const app = await buildApp();
const timers: NodeJS.Timeout[] = [];

async function shutdown(signal: string): Promise<void> {
  app.log.info(`${signal} received, shutting down`);
  for (const timer of timers) {
    clearInterval(timer);
  }
  await app.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

function sendReminders(): void {
  runBookingReminders()
    .then((counts) => {
      if (counts.pickup + counts.returns + counts.overdue > 0) {
        app.log.info(counts, 'Booking reminders sent');
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function watchInsurance(): void {
  runInsuranceWatch()
    .then((counts) => {
      if (counts.warned + counts.paused > 0) {
        app.log.info(counts, 'Insurance watch');
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function watchStuckWork(): void {
  runStuckWatch()
    .then((counts) => {
      if (counts.carReview + counts.carDropoff + counts.paymentReview + counts.overdueReturn > 0) {
        app.log.info(counts, 'Stuck work alerts sent');
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function watchAvailabilityAlerts(): void {
  runAvailabilityAlerts()
    .then((counts) => {
      if (counts.notified > 0) {
        app.log.info(counts, 'Availability alerts');
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function cleanUpSessions(): void {
  purgeOldSessions()
    .then((removed) => {
      if (removed > 0) {
        app.log.info(`Removed ${removed} old app sessions`);
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function cleanUpSupportMessages(): void {
  purgeOldSupportMessages()
    .then((removed) => {
      if (removed > 0) {
        app.log.info(`Removed ${removed} old support messages`);
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function checkPendingPayments(): void {
  reconcilePendingPayments()
    .then((settled) => {
      if (settled > 0) {
        app.log.info(`Settled ${settled} payments whose confirmation had not arrived`);
      }
    })
    .catch((error: unknown) => app.log.error(error));
}

function every(milliseconds: number, work: () => void): void {
  const timer = setInterval(work, milliseconds);
  timer.unref();
  timers.push(timer);
}

try {
  await runMigrations(app.log);
  await app.listen({ port: config.port, host: config.host });

  every(60_000, () => {
    expireStaleBookings().catch((error: unknown) => app.log.error(error));
  });
  every(30_000, checkPendingPayments);
  watchAvailabilityAlerts();
  every(300_000, watchAvailabilityAlerts);
  sendReminders();
  every(3_600_000, sendReminders);
  watchInsurance();
  every(3_600_000, watchInsurance);
  watchStuckWork();
  every(3_600_000, watchStuckWork);
  cleanUpSessions();
  every(86_400_000, cleanUpSessions);
  cleanUpSupportMessages();
  every(86_400_000, cleanUpSupportMessages);

  app.log.info(`Via Nostra API running on http://localhost:${config.port}`);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

// File: backend/src/server.ts
// END OF FILE