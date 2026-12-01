// Project: Via Nostra
// File: backend/src/notifications/routes.ts
// Purpose: The web addresses for notifications: list yours, get the unread count for
//          the bell, mark one or all as read, and read or change which kinds of
//          notification you also want by email. People only ever see their own.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requireUser } from '../auth/guards.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';
import { EMAIL_KINDS } from './kinds.js';
import { getEmailPreferences, saveEmailPreferences } from './preferences.js';
import { countUnread, listNotifications, markAllRead, markRead } from './repository.js';

const listSchema = paginationSchema.extend({
  unread: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});

// Only the kinds that can be switched off are accepted; anything else is refused.
const preferenceShape = Object.fromEntries(
  EMAIL_KINDS.filter((spec) => !spec.locked).map((spec) => [spec.kind, z.boolean().optional()]),
);
const preferencesSchema = z.strictObject({ preferences: z.strictObject(preferenceShape) });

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

  // ----- Email settings -----

  app.get('/account/email-preferences', { preHandler: requireUser }, async (request) => ({
    items: await getEmailPreferences(currentAccount(request).id),
  }));

  app.put('/account/email-preferences', { preHandler: requireUser }, async (request, reply) => {
    const body = preferencesSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const changes: Record<string, boolean> = {};
    for (const [kind, enabled] of Object.entries(body.data.preferences)) {
      if (typeof enabled === 'boolean') {
        changes[kind] = enabled;
      }
    }
    const userId = currentAccount(request).id;
    await saveEmailPreferences(userId, changes);
    return { items: await getEmailPreferences(userId) };
  });
}

// File: backend/src/notifications/routes.ts
// END OF FILE