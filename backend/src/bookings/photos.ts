// Project: Via Nostra
// File: backend/src/bookings/photos.ts
// Purpose: The web addresses for condition photos on a booking. A hub manager assigned to
//          the booking's hub adds up to 12 photos at hand-over and 12 at return (never on a
//          booking they are part of), and can remove one they added until the rental is
//          completed. The renter and the owner are told when the first photos of a stage
//          are added, and both can list and view the photos. Support and other staff who
//          can read bookings can view them too. Every addition and removal is audited.

import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { readUpload } from '../cars/uploads.js';
import { pool } from '../db.js';
import { mayWorkAtHub } from '../hubs/access.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { notifyMany } from '../notifications/service.js';
import { deleteFile, openFile, saveFile } from '../storage/files.js';
import { getBookingItem } from './repository.js';

const MAX_PER_STAGE = 12;

const stageQuery = z.object({ stage: z.enum(['handover', 'return']) });
const photoParams = z.object({ id: z.uuid(), photoId: z.uuid() });

// When each kind of photo can be added.
const UPLOAD_STATUSES: Record<'handover' | 'return', string[]> = {
  handover: ['confirmed', 'handed_over', 'in_progress'],
  return: ['in_progress', 'completed'],
};

async function listPhotos(bookingId: string, viewerId: string) {
  const result = await pool.query<{ id: string; stage: string; createdAt: Date; mine: boolean }>(
    `SELECT id, stage::text AS stage, created_at AS "createdAt",
            COALESCE(uploaded_by = $2, false) AS mine
     FROM booking_photos WHERE booking_id = $1 ORDER BY created_at, id`,
    [bookingId, viewerId],
  );
  return result.rows;
}

async function servePhoto(reply: FastifyReply, bookingId: string, photoId: string): Promise<FastifyReply> {
  const found = await pool.query<{ storageKey: string; mimeType: string }>(
    `SELECT storage_key AS "storageKey", mime_type AS "mimeType"
     FROM booking_photos WHERE id = $1 AND booking_id = $2`,
    [photoId, bookingId],
  );
  const photo = found.rows[0];
  if (!photo) {
    return sendError(reply, 404, 'Not Found', 'Photo not found');
  }
  return reply
    .header('Content-Type', photo.mimeType)
    .header('Content-Disposition', 'inline')
    .header('Cache-Control', 'private, max-age=3600')
    .header('X-Content-Type-Options', 'nosniff')
    .send(openFile(photo.storageKey));
}

export async function bookingPhotoRoutes(app: FastifyInstance): Promise<void> {
  // ----- Hub staff: add and remove photos -----

  app.post(
    '/admin/bookings/:id/photos',
    { preHandler: requirePermission('cars.inspect'), config: { rateLimit: { max: 60, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const query = stageQuery.safeParse(request.query);
      if (!query.success) {
        return sendValidationError(reply, query.error);
      }
      const { stage } = query.data;
      const actor = currentAccount(request);

      const booking = await getBookingItem(params.data.id);
      if (!booking) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      if (booking.renterId === actor.id || booking.ownerId === actor.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot handle your own booking');
      }
      if (!(await mayWorkAtHub(actor, booking.hubId))) {
        return sendError(reply, 403, 'Forbidden', 'You are not assigned to this booking\'s hub');
      }
      if (!UPLOAD_STATUSES[stage].includes(booking.status)) {
        return sendError(
          reply,
          409,
          'Conflict',
          stage === 'handover'
            ? 'Hand-over photos can be added once the booking is paid, until the car is returned'
            : 'Return photos can be added once the rental is under way',
        );
      }

      const counted = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM booking_photos WHERE booking_id = $1 AND stage = $2::booking_photo_stage`,
        [booking.id, stage],
      );
      const existing = counted.rows[0]?.count ?? 0;
      if (existing >= MAX_PER_STAGE) {
        return sendError(reply, 409, 'Conflict', `A booking can have at most ${MAX_PER_STAGE} photos at each stage`);
      }

      const upload = await readUpload(request, reply, { allowPdf: false });
      if (!('buffer' in upload)) {
        return upload;
      }
      const storageKey = await saveFile('booking-photos', upload.buffer);
      let photo: { id: string; stage: string; createdAt: Date } | undefined;
      try {
        const inserted = await pool.query<{ id: string; stage: string; createdAt: Date }>(
          `INSERT INTO booking_photos (booking_id, stage, storage_key, mime_type, size_bytes, uploaded_by)
           VALUES ($1, $2::booking_photo_stage, $3, $4, $5, $6)
           RETURNING id, stage::text AS stage, created_at AS "createdAt"`,
          [booking.id, stage, storageKey, upload.mime, upload.buffer.length, actor.id],
        );
        photo = inserted.rows[0];
      } catch (error) {
        await deleteFile(storageKey).catch(() => undefined);
        throw error;
      }

      // Tell both people once, when the first photos of a stage appear.
      if (existing === 0) {
        const title =
          stage === 'handover' ? 'Photos of the car were added at hand-over' : 'Photos of the car were added at return';
        await notifyMany(
          [booking.renterId, booking.ownerId].map((userId) => ({
            userId,
            kind: 'booking' as const,
            title,
            body: `${booking.carMake} ${booking.carModel}: the hub photographed the car. You can see the photos on the booking.`,
            link: `/bookings/${booking.id}/photos`,
          })),
        );
      }
      await recordAudit({
        actorId: actor.id,
        action: 'booking.photo_added',
        entityType: 'booking',
        entityId: booking.id,
        metadata: { stage, photoId: photo?.id ?? null },
        ip: request.ip,
      });
      return reply.code(201).send({ photo });
    },
  );

  app.delete(
    '/admin/bookings/:id/photos/:photoId',
    { preHandler: requirePermission('cars.inspect') },
    async (request, reply) => {
      const params = photoParams.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const actor = currentAccount(request);
      const found = await pool.query<{ storageKey: string; uploadedBy: string | null; status: string }>(
        `SELECT p.storage_key AS "storageKey", p.uploaded_by AS "uploadedBy", b.status::text AS status
         FROM booking_photos p JOIN bookings b ON b.id = p.booking_id
         WHERE p.id = $1 AND p.booking_id = $2`,
        [params.data.photoId, params.data.id],
      );
      const photo = found.rows[0];
      if (!photo) {
        return sendError(reply, 404, 'Not Found', 'Photo not found');
      }
      if (photo.uploadedBy !== actor.id && !actor.roles.includes('super_admin')) {
        return sendError(reply, 403, 'Forbidden', 'Only the person who added a photo, or a super admin, can remove it');
      }
      if (photo.status === 'completed') {
        return sendError(reply, 409, 'Conflict', 'Photos are kept as evidence once the rental is completed');
      }
      await pool.query(`DELETE FROM booking_photos WHERE id = $1`, [params.data.photoId]);
      await deleteFile(photo.storageKey).catch(() => undefined);
      await recordAudit({
        actorId: actor.id,
        action: 'booking.photo_removed',
        entityType: 'booking',
        entityId: params.data.id,
        metadata: { photoId: params.data.photoId },
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  // ----- Staff who can read bookings: look at the photos -----

  app.get('/admin/bookings/:id/photos', { preHandler: requirePermission('bookings.read') }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    if (!(await getBookingItem(params.data.id))) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return { items: await listPhotos(params.data.id, currentAccount(request).id) };
  });

  app.get(
    '/admin/bookings/:id/photos/:photoId',
    { preHandler: requirePermission('bookings.read') },
    async (request, reply) => {
      const params = photoParams.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      return servePhoto(reply, params.data.id, params.data.photoId);
    },
  );

  // ----- The renter and the owner of the booking -----

  app.get('/bookings/:id/photos', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const booking = await getBookingItem(params.data.id);
    if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return { items: await listPhotos(booking.id, account.id) };
  });

  app.get('/bookings/:id/photos/:photoId', { preHandler: requireUser }, async (request, reply) => {
    const params = photoParams.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const booking = await getBookingItem(params.data.id);
    if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    return servePhoto(reply, booking.id, params.data.photoId);
  });
}

// File: backend/src/bookings/photos.ts
// END OF FILE