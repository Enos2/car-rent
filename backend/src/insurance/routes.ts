// Project: Via Nostra
// File: backend/src/insurance/routes.ts
// Purpose: The web addresses for insurance renewals. An owner sees their car's insurance
//          status and uploads a renewed policy (a PDF or photo with its new end date)
//          for a live or paused car. Hub managers and super admins list the renewals,
//          open the document (every opening is audited), and approve or reject it. An
//          approval updates the car's insurance record and puts the car back live if it
//          was paused because its insurance ended. Staff cannot review a renewal for
//          their own car.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { readUpload } from '../cars/uploads.js';
import { todayIso } from '../cars/rules.js';
import { pool } from '../db.js';
import {
  idParamSchema,
  isUniqueViolation,
  paginationSchema,
  sendError,
  sendValidationError,
} from '../http.js';
import { notify, notifyMany } from '../notifications/service.js';
import { deleteFile, openFile, saveFile } from '../storage/files.js';

const renewQuery = z.object({ expiresOn: z.iso.date() });
const listQuery = paginationSchema.extend({
  status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
});
const rejectSchema = z.strictObject({ reason: z.string().trim().min(5).max(500) });

const NAIROBI_TODAY = `(now() AT TIME ZONE 'Africa/Nairobi')::date`;

type RenewalRow = {
  id: string;
  carId: string;
  storageKey: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  expiresOn: string;
  status: string;
  ownerId: string;
  carStatus: string;
  paused: boolean;
  make: string;
  model: string;
  plate: string;
};

const RENEWAL_FOR_UPDATE = `
  SELECT r.id, r.car_id AS "carId", r.storage_key AS "storageKey", r.original_name AS "originalName",
         r.mime_type AS "mimeType", r.size_bytes AS "sizeBytes",
         to_char(r.expires_on, 'YYYY-MM-DD') AS "expiresOn", r.status::text AS status,
         c.owner_id AS "ownerId", c.status::text AS "carStatus", c.insurance_paused AS paused,
         c.make, c.model, c.plate_number AS plate
  FROM insurance_renewals r JOIN cars c ON c.id = r.car_id
  WHERE r.id = $1
  FOR UPDATE OF r, c
`;

export async function insuranceRoutes(app: FastifyInstance): Promise<void> {
  // ----- For owners -----

  app.get('/cars/:id/insurance', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const car = await pool.query<{ status: string; paused: boolean }>(
      `SELECT status::text AS status, insurance_paused AS paused FROM cars WHERE id = $1 AND owner_id = $2`,
      [params.data.id, currentAccount(request).id],
    );
    if (!car.rows[0]) {
      return sendError(reply, 404, 'Not Found', 'Car not found');
    }

    const [current, pending, rejected] = await Promise.all([
      pool.query<{ expiresOn: string | null; daysLeft: number | null }>(
        `SELECT to_char(expires_on, 'YYYY-MM-DD') AS "expiresOn",
                (expires_on - ${NAIROBI_TODAY})::int AS "daysLeft"
         FROM car_documents WHERE car_id = $1 AND doc_type = 'insurance'`,
        [params.data.id],
      ),
      pool.query<{ id: string; expiresOn: string; createdAt: Date }>(
        `SELECT id, to_char(expires_on, 'YYYY-MM-DD') AS "expiresOn", created_at AS "createdAt"
         FROM insurance_renewals WHERE car_id = $1 AND status = 'pending'`,
        [params.data.id],
      ),
      // The last refusal, unless a newer renewal has been sent since.
      pool.query<{ reason: string | null; reviewedAt: Date | null }>(
        `SELECT r.rejection_reason AS reason, r.reviewed_at AS "reviewedAt"
         FROM insurance_renewals r
         WHERE r.car_id = $1 AND r.status = 'rejected'
           AND NOT EXISTS (SELECT 1 FROM insurance_renewals a
                           WHERE a.car_id = r.car_id AND a.status IN ('pending', 'approved')
                             AND a.created_at > r.created_at)
         ORDER BY r.created_at DESC LIMIT 1`,
        [params.data.id],
      ),
    ]);

    const document = current.rows[0];
    return {
      car: { status: car.rows[0].status, pausedForInsurance: car.rows[0].paused },
      insurance:
        document && document.expiresOn !== null && document.daysLeft !== null
          ? { expiresOn: document.expiresOn, daysLeft: document.daysLeft, expired: document.daysLeft <= 0 }
          : null,
      pending: pending.rows[0] ?? null,
      lastRejected: rejected.rows[0] ?? null,
    };
  });

  app.post(
    '/cars/:id/insurance',
    { preHandler: requireUser, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const query = renewQuery.safeParse(request.query);
      if (!query.success) {
        return sendValidationError(reply, query.error);
      }
      const account = currentAccount(request);

      const found = await pool.query<{
        status: string;
        make: string;
        model: string;
        plate: string;
        currentExpiry: string | null;
      }>(
        `SELECT c.status::text AS status, c.make, c.model, c.plate_number AS plate,
                to_char(d.expires_on, 'YYYY-MM-DD') AS "currentExpiry"
         FROM cars c LEFT JOIN car_documents d ON d.car_id = c.id AND d.doc_type = 'insurance'
         WHERE c.id = $1 AND c.owner_id = $2`,
        [params.data.id, account.id],
      );
      const car = found.rows[0];
      if (!car) {
        return sendError(reply, 404, 'Not Found', 'Car not found');
      }
      if (car.status !== 'live' && car.status !== 'paused') {
        return sendError(
          reply,
          409,
          'Conflict',
          'Insurance renewals are for cars that are live or paused. Before that, upload the insurance with the car\'s documents',
        );
      }
      if (query.data.expiresOn <= todayIso()) {
        return sendError(reply, 400, 'Bad Request', 'The new end date must be in the future');
      }
      if (car.currentExpiry && query.data.expiresOn <= car.currentExpiry) {
        return sendError(reply, 400, 'Bad Request', `The new policy must end after the current one (${car.currentExpiry})`);
      }
      const waiting = await pool.query(
        `SELECT 1 FROM insurance_renewals WHERE car_id = $1 AND status = 'pending'`,
        [params.data.id],
      );
      if ((waiting.rowCount ?? 0) > 0) {
        return sendError(reply, 409, 'Conflict', 'A renewal is already waiting to be checked');
      }

      const upload = await readUpload(request, reply, { allowPdf: true });
      if (!('buffer' in upload)) {
        return upload;
      }
      const storageKey = await saveFile('insurance-renewals', upload.buffer);
      try {
        const inserted = await pool.query<{ id: string; createdAt: Date }>(
          `INSERT INTO insurance_renewals (car_id, storage_key, original_name, mime_type, size_bytes, expires_on)
           VALUES ($1, $2, $3, $4, $5, $6::date) RETURNING id, created_at AS "createdAt"`,
          [params.data.id, storageKey, upload.originalName, upload.mime, upload.buffer.length, query.data.expiresOn],
        );
        const renewal = inserted.rows[0];

        const staff = await pool.query<{ id: string }>(
          `SELECT id FROM users WHERE is_active AND roles && ARRAY['hub_manager', 'super_admin']::text[]`,
        );
        await notifyMany(
          staff.rows
            .filter((member) => member.id !== account.id)
            .map((member) => ({
              userId: member.id,
              kind: 'car' as const,
              title: 'An insurance renewal needs checking',
              body: `${car.make} ${car.model} (${car.plate}): the owner uploaded a renewed policy ending ${query.data.expiresOn}.`,
              link: '/admin/insurance',
            })),
        );
        return reply.code(201).send({ renewal: { id: renewal?.id, expiresOn: query.data.expiresOn, createdAt: renewal?.createdAt } });
      } catch (error) {
        await deleteFile(storageKey).catch(() => undefined);
        if (isUniqueViolation(error)) {
          return sendError(reply, 409, 'Conflict', 'A renewal is already waiting to be checked');
        }
        throw error;
      }
    },
  );

  // ----- For staff -----

  app.get('/admin/insurance-renewals', { preHandler: requirePermission('cars.review') }, async (request, reply) => {
    const query = listQuery.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const [total, items] = await Promise.all([
      pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM insurance_renewals WHERE status = $1::renewal_status`,
        [query.data.status],
      ),
      pool.query(
        `SELECT r.id, r.car_id AS "carId", c.make, c.model, c.plate_number AS "plateNumber",
                c.status::text AS "carStatus", c.insurance_paused AS "pausedForInsurance",
                c.owner_id AS "ownerId", COALESCE(u.company_name, u.full_name) AS "ownerName",
                to_char(r.expires_on, 'YYYY-MM-DD') AS "newExpiresOn",
                to_char(d.expires_on, 'YYYY-MM-DD') AS "currentExpiresOn",
                r.mime_type AS "mimeType", r.status::text AS status,
                r.rejection_reason AS "rejectionReason", r.created_at AS "createdAt",
                r.reviewed_at AS "reviewedAt"
         FROM insurance_renewals r
         JOIN cars c ON c.id = r.car_id
         JOIN users u ON u.id = c.owner_id
         LEFT JOIN car_documents d ON d.car_id = c.id AND d.doc_type = 'insurance'
         WHERE r.status = $1::renewal_status
         ORDER BY r.created_at DESC LIMIT $2 OFFSET $3`,
        [query.data.status, query.data.limit, query.data.offset],
      ),
    ]);
    return {
      items: items.rows,
      total: total.rows[0]?.count ?? 0,
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.get(
    '/admin/insurance-renewals/:id/file',
    { preHandler: requirePermission('cars.review'), config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const found = await pool.query<{ storageKey: string; mimeType: string; carId: string }>(
        `SELECT storage_key AS "storageKey", mime_type AS "mimeType", car_id AS "carId"
         FROM insurance_renewals WHERE id = $1`,
        [params.data.id],
      );
      const renewal = found.rows[0];
      if (!renewal) {
        return sendError(reply, 404, 'Not Found', 'Renewal not found');
      }
      await recordAudit({
        actorId: currentAccount(request).id,
        action: 'insurance.document_viewed',
        entityType: 'insurance_renewal',
        entityId: params.data.id,
        metadata: { carId: renewal.carId },
        ip: request.ip,
      });
      return reply
        .header('Content-Type', renewal.mimeType)
        .header('Content-Disposition', 'inline')
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(openFile(renewal.storageKey));
    },
  );

  app.post(
    '/admin/insurance-renewals/:id/approve',
    { preHandler: requirePermission('cars.review') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const actor = currentAccount(request);
      const client = await pool.connect();
      let renewal: RenewalRow | undefined;
      let resumed = false;
      try {
        await client.query('BEGIN');
        const found = await client.query<RenewalRow>(RENEWAL_FOR_UPDATE, [params.data.id]);
        renewal = found.rows[0];
        if (!renewal) {
          await client.query('ROLLBACK');
          return sendError(reply, 404, 'Not Found', 'Renewal not found');
        }
        if (renewal.ownerId === actor.id) {
          await client.query('ROLLBACK');
          return sendError(reply, 403, 'Forbidden', 'You cannot review the insurance of your own car');
        }
        if (renewal.status !== 'pending') {
          await client.query('ROLLBACK');
          return sendError(reply, 409, 'Conflict', 'This renewal was already reviewed');
        }

        // The car's insurance record becomes the renewed policy.
        await client.query(
          `INSERT INTO car_documents (car_id, doc_type, storage_key, original_name, mime_type, size_bytes, expires_on)
           VALUES ($1, 'insurance', $2, $3, $4, $5, $6::date)
           ON CONFLICT (car_id, doc_type) DO UPDATE
             SET storage_key = EXCLUDED.storage_key, original_name = EXCLUDED.original_name,
                 mime_type = EXCLUDED.mime_type, size_bytes = EXCLUDED.size_bytes,
                 expires_on = EXCLUDED.expires_on, created_at = now()`,
          [renewal.carId, renewal.storageKey, renewal.originalName, renewal.mimeType, renewal.sizeBytes, renewal.expiresOn],
        );
        await client.query(
          `UPDATE insurance_renewals SET status = 'approved', reviewed_by = $2, reviewed_at = now() WHERE id = $1`,
          [renewal.id, actor.id],
        );
        // A car paused only because its insurance ended goes live again by itself.
        const back = await client.query(
          `UPDATE cars SET status = 'live', insurance_paused = false, updated_at = now()
           WHERE id = $1 AND status = 'paused' AND insurance_paused = true RETURNING id`,
          [renewal.carId],
        );
        resumed = (back.rowCount ?? 0) > 0;
        if (!resumed) {
          await client.query(`UPDATE cars SET insurance_paused = false WHERE id = $1`, [renewal.carId]);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }

      await notify({
        userId: renewal.ownerId,
        kind: 'car',
        title: 'Your insurance renewal was approved',
        body: `${renewal.make} ${renewal.model} (${renewal.plate}): the new policy is valid until ${renewal.expiresOn}.${resumed ? ' Your car is live again.' : ''}`,
        link: `/owner/cars/${renewal.carId}/insurance`,
      });
      await recordAudit({
        actorId: actor.id,
        action: 'insurance.renewal_approved',
        entityType: 'insurance_renewal',
        entityId: renewal.id,
        metadata: { carId: renewal.carId, expiresOn: renewal.expiresOn, carResumed: resumed },
        ip: request.ip,
      });
      return { ok: true, carResumed: resumed };
    },
  );

  app.post(
    '/admin/insurance-renewals/:id/reject',
    { preHandler: requirePermission('cars.review') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = rejectSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const actor = currentAccount(request);
      const client = await pool.connect();
      let renewal: RenewalRow | undefined;
      try {
        await client.query('BEGIN');
        const found = await client.query<RenewalRow>(RENEWAL_FOR_UPDATE, [params.data.id]);
        renewal = found.rows[0];
        if (!renewal) {
          await client.query('ROLLBACK');
          return sendError(reply, 404, 'Not Found', 'Renewal not found');
        }
        if (renewal.ownerId === actor.id) {
          await client.query('ROLLBACK');
          return sendError(reply, 403, 'Forbidden', 'You cannot review the insurance of your own car');
        }
        if (renewal.status !== 'pending') {
          await client.query('ROLLBACK');
          return sendError(reply, 409, 'Conflict', 'This renewal was already reviewed');
        }
        await client.query(
          `UPDATE insurance_renewals SET status = 'rejected', rejection_reason = $2, reviewed_by = $3, reviewed_at = now()
           WHERE id = $1`,
          [renewal.id, body.data.reason, actor.id],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }

      await notify({
        userId: renewal.ownerId,
        kind: 'car',
        title: 'Your insurance renewal was not accepted',
        body: `${renewal.make} ${renewal.model} (${renewal.plate}): ${body.data.reason}. Please upload the policy again.`,
        link: `/owner/cars/${renewal.carId}/insurance`,
      });
      await recordAudit({
        actorId: actor.id,
        action: 'insurance.renewal_rejected',
        entityType: 'insurance_renewal',
        entityId: renewal.id,
        metadata: { carId: renewal.carId, reason: body.data.reason },
        ip: request.ip,
      });
      return { ok: true };
    },
  );
}

// File: backend/src/insurance/routes.ts
// END OF FILE