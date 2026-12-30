// Project: Via Nostra
// File: backend/src/bookings/agreement.ts
// Purpose: The renter accepts the rental agreement online. The renter, the owner and staff
//          can see when. Change AGREEMENT_VERSION whenever the wording on the website
//          (components/AgreementSheet.tsx) changes, so each acceptance says what it covered.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requireUser } from '../auth/guards.js';
import { hasPermission } from '../auth/permissions.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';

export const AGREEMENT_VERSION = '2026-12-29';

const acceptSchema = z.strictObject({ version: z.literal(AGREEMENT_VERSION) });

export async function agreementRoutes(app: FastifyInstance): Promise<void> {
  app.get('/bookings/:id/agreement', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const result = await pool.query<{ renterId: string; ownerId: string; acceptedAt: Date | null; version: string | null }>(
      `SELECT renter_id AS "renterId", owner_id AS "ownerId",
              agreement_accepted_at AS "acceptedAt", agreement_version AS version
       FROM bookings WHERE id = $1`,
      [params.data.id],
    );
    const row = result.rows[0];
    const allowed =
      row && (row.renterId === account.id || row.ownerId === account.id || hasPermission(account.roles, 'bookings.read'));
    if (!row || !allowed) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return { acceptedAt: row.acceptedAt, version: row.version, currentVersion: AGREEMENT_VERSION };
  });

  app.post('/bookings/:id/agreement/accept', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const body = acceptSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const account = currentAccount(request);
    // Only the renter, only once, and only for a paid booking that has not ended.
    const updated = await pool.query(
      `UPDATE bookings SET agreement_accepted_at = now(), agreement_version = $3
       WHERE id = $1 AND renter_id = $2 AND agreement_accepted_at IS NULL
         AND status IN ('confirmed', 'handed_over', 'in_progress')`,
      [params.data.id, account.id, body.data.version],
    );
    if (updated.rowCount === 0) {
      return sendError(reply, 409, 'Conflict', 'This agreement cannot be accepted now.');
    }
    await recordAudit({
      actorId: account.id,
      action: 'booking.agreement_accepted',
      entityType: 'booking',
      entityId: params.data.id,
      ip: request.ip,
    });
    return { accepted: true };
  });
}

// File: backend/src/bookings/agreement.ts
// END OF FILE