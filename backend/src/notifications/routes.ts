// Project: Via Nostra
// File: backend/src/notifications/routes.ts
// Purpose: The web addresses for notifications: list yours, get the unread count for
//          the bell, mark one as read, or mark all as read. People only ever see
//          their own notifications.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';
import { countUnread, listNotifications, markAllRead, markRead } from './repository.js';

const listSchema = paginationSchema.extend({
  unread: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

export async function notificationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/notifications', { preHandler: requireUser }, async (request, reply) => {
    const query = listSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const userId = currentAccount(request).id;
    const { items, total } = await listNotifications(userId, {
      unreadOnly: query.data.unread ?? false,
      limit: query.data.limit,
      offset: query.data.offset,
    });
    return {
      items,
      total,
      unreadCount: await countUnread(userId),
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.get('/notifications/unread-count', { preHandler: requireUser }, async (request) => ({
    count: await countUnread(currentAccount(request).id),
  }));

  app.post('/notifications/read-all', { preHandler: requireUser }, async (request) => ({
    updated: await markAllRead(currentAccount(request).id),
  }));

  app.post('/notifications/:id/read', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const found = await markRead(currentAccount(request).id, params.data.id);
    if (!found) {
      return sendError(reply, 404, 'Not Found', 'Notification not found');
    }
    return { ok: true };
  });
}

// File: backend/src/notifications/routes.ts
// END OF FILE