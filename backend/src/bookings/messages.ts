// Project: Via Nostra
// File: backend/src/bookings/messages.ts
// Purpose: The web addresses for the conversation on a booking: the renter and the owner
//          read and send messages about pick-up, return and anything else. Messages can
//          be sent once the booking is paid and until 14 days after the car is returned.
//          The other person is told (one notification for a burst of messages). Support
//          staff can read a conversation to handle a dispute, and every reading is
//          audited. Nobody else can see it.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { notify } from '../notifications/service.js';
import { getBookingItem } from './repository.js';
import type { BookingListItem } from './repository.js';

const CHAT_STATUSES = ['confirmed', 'handed_over', 'in_progress', 'completed'];
const CLOSES_AFTER_MS = 14 * 86_400_000;

const sendSchema = z.strictObject({ body: z.string().trim().min(1).max(1000) });

type Row = { id: string; senderId: string; body: string; createdAt: Date; senderName: string };

// Why a message cannot be sent right now, or null when it can.
function closedReason(booking: BookingListItem): string | null {
  if (booking.status === 'pending_payment') {
    return 'You can message each other once the booking is paid.';
  }
  if (!CHAT_STATUSES.includes(booking.status)) {
    return 'This booking ended, so the conversation is closed.';
  }
  if (booking.status === 'completed' && booking.returnedAt && Date.now() - booking.returnedAt.getTime() > CLOSES_AFTER_MS) {
    return 'The conversation closed 14 days after the car was returned.';
  }
  return null;
}

async function loadMessages(booking: BookingListItem, viewerId: string | null) {
  const result = await pool.query<Row>(
    `SELECT m.id, m.sender_id AS "senderId", m.body, m.created_at AS "createdAt",
            COALESCE(u.company_name, split_part(u.full_name, ' ', 1)) AS "senderName"
     FROM booking_messages m JOIN users u ON u.id = m.sender_id
     WHERE m.booking_id = $1
     ORDER BY m.created_at DESC, m.id LIMIT 200`,
    [booking.id],
  );
  return result.rows.reverse().map((row) => ({
    id: row.id,
    senderRole: row.senderId === booking.renterId ? 'renter' : 'owner',
    senderName: row.senderName,
    body: row.body,
    createdAt: row.createdAt,
    mine: viewerId !== null && row.senderId === viewerId,
  }));
}

export async function bookingMessageRoutes(app: FastifyInstance): Promise<void> {
  app.get('/bookings/:id/messages', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const account = currentAccount(request);
    const booking = await getBookingItem(params.data.id);
    if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
      return sendError(reply, 404, 'Not Found', 'Booking not found');
    }
    const reason = closedReason(booking);
    return { messages: await loadMessages(booking, account.id), canSend: reason === null, reason };
  });

  app.post(
    '/bookings/:id/messages',
    { preHandler: requireUser, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = sendSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      const booking = await getBookingItem(params.data.id);
      if (!booking || (booking.renterId !== account.id && booking.ownerId !== account.id)) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      const reason = closedReason(booking);
      if (reason) {
        return sendError(reply, 409, 'Conflict', reason);
      }

      const inserted = await pool.query<{ id: string; createdAt: Date }>(
        `INSERT INTO booking_messages (booking_id, sender_id, body) VALUES ($1, $2, $3)
         RETURNING id, created_at AS "createdAt"`,
        [booking.id, account.id, body.data.body],
      );

      // One notification for a burst of messages: skip it while the last one is unread.
      const otherId = booking.renterId === account.id ? booking.ownerId : booking.renterId;
      const link = `/bookings/${booking.id}/messages`;
      const waiting = await pool.query(
        `SELECT 1 FROM notifications
         WHERE user_id = $1 AND kind = 'message' AND link = $2 AND read_at IS NULL
           AND created_at > now() - interval '5 minutes' LIMIT 1`,
        [otherId, link],
      );
      if ((waiting.rowCount ?? 0) === 0) {
        await notify({
          userId: otherId,
          kind: 'message',
          title: `New message from ${account.fullName.split(' ')[0] ?? 'someone'}`,
          body: body.data.body.slice(0, 200),
          link,
        });
      }

      return reply.code(201).send({
        message: {
          id: inserted.rows[0]?.id,
          senderRole: booking.renterId === account.id ? 'renter' : 'owner',
          senderName: account.fullName.split(' ')[0] ?? '',
          body: body.data.body,
          createdAt: inserted.rows[0]?.createdAt,
          mine: true,
        },
      });
    },
  );

  // For support staff handling a dispute. Every reading is recorded.
  app.get(
    '/admin/bookings/:id/messages',
    { preHandler: requirePermission('support.handle') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const booking = await getBookingItem(params.data.id);
      if (!booking) {
        return sendError(reply, 404, 'Not Found', 'Booking not found');
      }
      await recordAudit({
        actorId: currentAccount(request).id,
        action: 'booking.messages_viewed',
        entityType: 'booking',
        entityId: booking.id,
        ip: request.ip,
      });
      return { messages: await loadMessages(booking, null) };
    },
  );
}

// File: backend/src/bookings/messages.ts
// END OF FILE