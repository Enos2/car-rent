// Project: Via Nostra
// File: backend/src/operations/routes.ts
// Purpose: The web address for the staff "today board": GET /admin/today, optionally
//          for one hub. Staff see only the hubs they are assigned to; super admins see
//          every hub.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { currentAccount, requirePermission } from '../auth/guards.js';
import { sendValidationError } from '../http.js';
import { getTodayBoard } from './today.js';

const querySchema = z.object({ hubId: z.uuid().optional() });

export async function todayRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/today', { preHandler: requirePermission('bookings.read') }, async (request, reply) => {
    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    return getTodayBoard(currentAccount(request), query.data.hubId);
  });
}

// File: backend/src/operations/routes.ts
// END OF FILE