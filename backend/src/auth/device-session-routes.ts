// Project: Via Nostra
// File: backend/src/auth/device-session-routes.ts
// Purpose: The web addresses for app logins: swap a refresh token for a new one
//          (POST /auth/refresh), log out the device in use (POST /auth/logout), and
//          list or end the devices where you are logged in (GET /account/sessions and
//          DELETE /account/sessions/:id). A copied refresh token ends its session and
//          tells the person.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { idParamSchema, sendError, sendValidationError } from '../http.js';
import { notify } from '../notifications/service.js';
import { findUserById } from '../users/repository.js';
import { currentAccount, requireUser } from './guards.js';
import { listSessions, revokeSession, rotateRefreshToken } from './device-sessions.js';
import { signSession } from './session.js';

const refreshSchema = z.strictObject({
  refreshToken: z.string().regex(/^vnr_[A-Za-z0-9_-]{60,100}$/, 'is not a valid token'),
});

export async function sessionRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/auth/refresh',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const body = refreshSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }

      const outcome = await rotateRefreshToken(body.data.refreshToken);
      if (!outcome.ok) {
        if (outcome.reason === 'reuse') {
          await notify({
            userId: outcome.userId,
            kind: 'security',
            title: 'Your app login was ended for safety',
            body: 'An old login code from one of your devices was used again, which can mean it was copied. We logged that device out. If this was not you, change your password.',
            link: '/account/sessions',
          });
          await recordAudit({
            actorId: outcome.userId,
            action: 'account.refresh_token_reuse',
            entityType: 'user',
            entityId: outcome.userId,
            ip: request.ip,
          });
          return sendError(
            reply,
            401,
            'Unauthorized',
            'This login was ended for your safety. Please log in again',
          );
        }
        return sendError(reply, 401, 'Unauthorized', 'Your session has ended. Please log in again');
      }

      const user = await findUserById(outcome.userId);
      if (!user || !user.isActive) {
        await revokeSession(outcome.userId, outcome.sessionId, 'account_disabled');
        return sendError(reply, 401, 'Unauthorized', 'Your session has ended. Please log in again');
      }

      return {
        ...signSession(app, user.id, outcome.sessionId),
        refreshToken: outcome.refreshToken,
        sessionId: outcome.sessionId,
      };
    },
  );

  // Ends the login of the device that asks. A website login has no session to end.
  app.post('/auth/logout', { preHandler: requireUser }, async (request) => {
    const sessionId = request.user.sid;
    if (sessionId) {
      await revokeSession(currentAccount(request).id, sessionId, 'logout');
    }
    return { ok: true };
  });

  app.get('/account/sessions', { preHandler: requireUser }, async (request) => {
    const sessions = await listSessions(currentAccount(request).id);
    return {
      items: sessions.map((session) => ({ ...session, current: session.id === request.user.sid })),
    };
  });

  app.delete('/account/sessions/:id', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const ended = await revokeSession(currentAccount(request).id, params.data.id, 'revoked_by_user');
    if (!ended) {
      return sendError(reply, 404, 'Not Found', 'Device not found');
    }
    return { ok: true };
  });
}

// File: backend/src/auth/device-session-routes.ts
// END OF FILE