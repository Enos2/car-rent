// Project: Via Nostra
// File: backend/src/push/routes.ts
// Purpose: The web addresses a phone uses to turn push notifications on (POST
//          /account/push-token) and off (POST /account/push-token/remove). The address
//          is tied to the device session that registered it.

import type { FastifyInstance } from 'fastify';
import { currentAccount, requireUser } from '../auth/guards.js';
import { sendValidationError } from '../http.js';
import { registerPushToken, removePushToken } from './repository.js';
import { registerPushSchema, removePushSchema } from './schemas.js';

export async function pushRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/account/push-token',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = registerPushSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      await registerPushToken(
        currentAccount(request).id,
        request.user.sid ?? null,
        body.data.token,
        body.data.platform,
      );
      return { ok: true };
    },
  );

  app.post(
    '/account/push-token/remove',
    { preHandler: requireUser, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = removePushSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      await removePushToken(currentAccount(request).id, body.data.token);
      return { ok: true };
    },
  );
}

// File: backend/src/push/routes.ts
// END OF FILE