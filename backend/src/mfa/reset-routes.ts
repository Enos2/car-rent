// Project: Via Nostra
// File: backend/src/mfa/reset-routes.ts
// Purpose: The web addresses for resetting two-factor login after a lost phone. Someone
//          who typed the right password can ask for a reset (this needs the login
//          attempt they are in the middle of). A different super admin approves or
//          rejects it; nobody can approve their own request, and approving needs the
//          person's email typed in as a double check.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission } from '../auth/guards.js';
import {
  idParamSchema,
  paginationSchema,
  sendError,
  sendValidationError,
} from '../http.js';
import { notify, notifyMany } from '../notifications/service.js';
import { findUserById } from '../users/repository.js';
import { getOpenChallenge } from './repository.js';
import {
  approveReset,
  createResetRequest,
  getResetRequest,
  listResetRequests,
  listSuperAdminIds,
  rejectReset,
} from './reset.js';

const lostSchema = z.strictObject({
  mfaToken: z.string().min(20).max(100),
  note: z.string().trim().max(300).optional(),
});

const listSchema = paginationSchema.extend({
  status: z.enum(['pending', 'approved', 'rejected', 'expired']).default('pending'),
});

const approveSchema = z.strictObject({
  confirmEmail: z.string().trim().toLowerCase().max(255),
});

const rejectSchema = z.strictObject({ reason: z.string().trim().min(5).max(500) });

export async function mfaResetRoutes(app: FastifyInstance): Promise<void> {
  // Public, but only works in the middle of a login whose password was right.
  app.post(
    '/auth/mfa/lost',
    { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const body = lostSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const challenge = await getOpenChallenge(body.data.mfaToken);
      if (!challenge) {
        return sendError(reply, 401, 'Unauthorized', 'This login attempt expired. Please log in again');
      }
      const person = await findUserById(challenge.userId);
      if (!person || !person.isActive) {
        return sendError(reply, 401, 'Unauthorized', 'This login attempt expired. Please log in again');
      }

      const outcome = await createResetRequest(person.id, body.data.note ? body.data.note : null);
      if (outcome === 'created') {
        const admins = await listSuperAdminIds(person.id);
        await notifyMany(
          admins.map((userId) => ({
            userId,
            kind: 'security',
            title: 'Someone asked to reset their two-factor login',
            body: `${person.fullName} (${person.email}) lost their phone and recovery codes. Check with them by phone or in person before you approve.`,
            link: '/admin/mfa-requests',
          })),
        );
        await notify({
          userId: person.id,
          kind: 'security',
          title: 'We received your request',
          body: 'A super admin must approve your two-factor reset. If this was not you, change your password at once.',
          link: '/account/security',
        });
        await recordAudit({
          actorId: person.id,
          action: 'account.mfa_reset_requested',
          entityType: 'user',
          entityId: person.id,
          ip: request.ip,
        });
      }
      // The same answer either way, so nothing leaks about earlier requests.
      return { ok: true };
    },
  );

  app.get('/admin/mfa-requests', { preHandler: requirePermission('staff.manage') }, async (request, reply) => {
    const query = listSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await listResetRequests(query.data.status, query.data.limit, query.data.offset);
    return {
      items: items.map((item) => ({
        id: item.id,
        userId: item.userId,
        email: item.email,
        fullName: item.fullName,
        roles: item.roles,
        note: item.note,
        status: item.status,
        decisionNote: item.decisionNote,
        createdAt: item.createdAt,
        decidedAt: item.decidedAt,
      })),
      total,
      limit: query.data.limit,
      offset: query.data.offset,
    };
  });

  app.post(
    '/admin/mfa-requests/:id/approve',
    { preHandler: requirePermission('staff.manage'), config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = approveSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const actor = currentAccount(request);
      const found = await getResetRequest(params.data.id);
      if (!found) {
        return sendError(reply, 404, 'Not Found', 'Request not found');
      }
      if (found.userId === actor.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot approve your own request');
      }
      if (found.email.toLowerCase() !== body.data.confirmEmail) {
        return sendError(reply, 400, 'Bad Request', 'The email you typed does not match this request');
      }

      const userId = await approveReset(found.id, actor.id);
      if (!userId) {
        return sendError(reply, 409, 'Conflict', 'This request was already decided or has expired');
      }
      await recordAudit({
        actorId: actor.id,
        action: 'account.mfa_reset_approved',
        entityType: 'user',
        entityId: userId,
        metadata: { requestId: found.id },
        ip: request.ip,
      });
      await notify({
        userId,
        kind: 'security',
        title: 'Two-factor login was reset',
        body: `${actor.fullName} reset your two-factor login after your request. Log in and set it up again. If you did not ask for this, change your password at once.`,
        link: '/account/security',
      });
      return { ok: true };
    },
  );

  app.post(
    '/admin/mfa-requests/:id/reject',
    { preHandler: requirePermission('staff.manage') },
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
      const found = await getResetRequest(params.data.id);
      if (!found) {
        return sendError(reply, 404, 'Not Found', 'Request not found');
      }
      if (found.userId === actor.id) {
        return sendError(reply, 403, 'Forbidden', 'You cannot decide your own request');
      }

      const userId = await rejectReset(found.id, actor.id, body.data.reason);
      if (!userId) {
        return sendError(reply, 409, 'Conflict', 'This request was already decided or has expired');
      }
      await recordAudit({
        actorId: actor.id,
        action: 'account.mfa_reset_rejected',
        entityType: 'user',
        entityId: userId,
        metadata: { requestId: found.id, reason: body.data.reason },
        ip: request.ip,
      });
      await notify({
        userId,
        kind: 'security',
        title: 'Your two-factor reset request was declined',
        body: `${body.data.reason}. If this was not you, change your password at once.`,
        link: '/account/security',
      });
      return { ok: true };
    },
  );
}

// File: backend/src/mfa/reset-routes.ts
// END OF FILE