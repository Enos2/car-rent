// Project: Via Nostra
// File: backend/src/promotions/routes.ts
// Purpose: The web addresses for the home feed and promotions. Anyone can read the
//          feed; verified owners promote their live cars, list and remove their
//          promotions; content staff hide or restore promotions. Owners are told
//          when staff act on their promotion.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';
import { notify } from '../notifications/service.js';
import {
  HIDDEN_BLOCK_DAYS,
  MAX_ACTIVE_PROMOTIONS,
  createPromotion,
  getFeed,
  hidePromotion,
  listAdminPromotions,
  listOwnerPromotions,
  removePromotion,
  showPromotion,
} from './repository.js';

const createSchema = z.strictObject({
  carId: z.uuid(),
  headline: z.string().trim().min(5).max(100),
  body: z.string().trim().max(500).optional(),
  days: z.number().int().min(1).max(30).default(7),
});

const feedQuerySchema = paginationSchema.extend({
  city: z.string().trim().min(1).max(100).optional(),
  countryCode: z.string().trim().length(2).toUpperCase().optional(),
});

const hideSchema = z.strictObject({ reason: z.string().trim().min(5).max(500) });

const adminListSchema = paginationSchema.extend({
  status: z.enum(['active', 'removed', 'hidden']).default('active'),
});

export async function promotionRoutes(app: FastifyInstance): Promise<void> {
  // Public: the ranked home feed.
  app.get('/feed', async (request, reply) => {
    const query = feedQuerySchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await getFeed(query.data);
    return { items, total, limit: query.data.limit, offset: query.data.offset };
  });

  // ----- Owners -----

  app.get('/promotions/mine', { preHandler: requireUser }, async (request) => ({
    items: await listOwnerPromotions(currentAccount(request).id),
  }));

  app.post(
    '/promotions',
    { preHandler: requireUser, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const account = currentAccount(request);
      if (!account.roles.includes('owner') || account.verificationStatus !== 'verified') {
        return sendError(reply, 403, 'Forbidden', 'Only verified owners can promote a car');
      }
      const body = createSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }

      const outcome = await createPromotion({
        ownerId: account.id,
        carId: body.data.carId,
        headline: body.data.headline,
        body: body.data.body ? body.data.body : null,
        days: body.data.days,
      });
      if (!outcome.ok) {
        switch (outcome.reason) {
          case 'not_found':
            return sendError(reply, 404, 'Not Found', 'Car not found');
          case 'not_live':
            return sendError(reply, 409, 'Conflict', 'Only a live car can be promoted');
          case 'blocked':
            return sendError(
              reply,
              409,
              'Conflict',
              `A promotion for this car was recently removed by our team. Try again in ${HIDDEN_BLOCK_DAYS} days`,
            );
          case 'limit':
            return sendError(
              reply,
              409,
              'Conflict',
              `You can have at most ${MAX_ACTIVE_PROMOTIONS} active promotions`,
            );
          case 'duplicate':
            return sendError(reply, 409, 'Conflict', 'This car already has an active promotion');
        }
      }
      return reply.code(201).send({ promotion: outcome.promotion });
    },
  );

  app.post('/promotions/:id/remove', { preHandler: requireUser }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const removed = await removePromotion(params.data.id, currentAccount(request).id);
    if (!removed) {
      return sendError(reply, 404, 'Not Found', 'Promotion not found, or it already ended');
    }
    return { ok: true };
  });

  // ----- Staff -----

  app.get('/admin/promotions', { preHandler: requirePermission('content.manage') }, async (request, reply) => {
    const query = adminListSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { items, total } = await listAdminPromotions(query.data);
    return { items, total, limit: query.data.limit, offset: query.data.offset };
  });

  app.post(
    '/admin/promotions/:id/hide',
    { preHandler: requirePermission('content.manage') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const body = hideSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const actor = currentAccount(request);
      const promotion = await hidePromotion(params.data.id, actor.id, body.data.reason);
      if (!promotion) {
        return sendError(reply, 409, 'Conflict', 'This promotion is not active');
      }

      await notify({
        userId: promotion.ownerId,
        kind: 'promotion',
        title: 'Your promotion was removed',
        body: `"${promotion.headline}": ${body.data.reason}`,
        link: '/owner/promotions',
      });
      await recordAudit({
        actorId: actor.id,
        action: 'promotion.hidden',
        entityType: 'promotion',
        entityId: promotion.id,
        metadata: { reason: body.data.reason, carId: promotion.carId },
        ip: request.ip,
      });
      return { promotion };
    },
  );

  app.post(
    '/admin/promotions/:id/show',
    { preHandler: requirePermission('content.manage') },
    async (request, reply) => {
      const params = idParamSchema.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const actor = currentAccount(request);
      const outcome = await showPromotion(params.data.id);
      if (!outcome.ok) {
        return outcome.reason === 'duplicate'
          ? sendError(reply, 409, 'Conflict', 'This car already has another active promotion')
          : sendError(reply, 409, 'Conflict', 'This promotion is not hidden');
      }
      await recordAudit({
        actorId: actor.id,
        action: 'promotion.restored',
        entityType: 'promotion',
        entityId: outcome.promotion.id,
        ip: request.ip,
      });
      return { promotion: outcome.promotion };
    },
  );
}

// File: backend/src/promotions/routes.ts
// END OF FILE