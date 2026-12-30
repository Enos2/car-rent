// Project: Via Nostra
// File: backend/src/app.ts
// Purpose: Builds the API: security headers, CORS, request-rate limits, file
//          uploads, login tokens, error handling, the rule that identity documents
//          need a confirmed email, the rule that a car whose insurance ended cannot be
//          resumed, and all routes under /api/v1.

import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import type { FastifyError, FastifyInstance } from 'fastify';
import { accountRoutes } from './accounts/routes.js';
import { adminUserRoutes } from './admin/users.routes.js';
import { alertRoutes } from './alerts/routes.js';
import { analyticsRoutes } from './analytics/routes.js';
import { sessionRoutes } from './auth/device-session-routes.js';
import { currentAccount, requireUser } from './auth/guards.js';
import { authRoutes } from './auth/routes.js';
import { adminBookingRoutes } from './bookings/admin.routes.js';
import { agreementRoutes } from './bookings/agreement.js';
import { bookingMessageRoutes } from './bookings/messages.js';
import { bookingPhotoRoutes } from './bookings/photos.js';
import { bookingRoutes } from './bookings/routes.js';
import { calendarRoutes } from './calendar/routes.js';
import { adminCarRoutes } from './cars/admin.routes.js';
import { carBlockRoutes } from './cars/blocks.js';
import { ownerCarRoutes } from './cars/owner.routes.js';
import { publicCarRoutes } from './cars/public.routes.js';
import { config } from './config.js';
import { disputeRoutes } from './disputes/routes.js';
import { extensionRoutes } from './extensions/routes.js';
import { favouriteRoutes } from './favourites/routes.js';
import { healthRoutes } from './health/routes.js';
import { hubDirectoryRoutes } from './hubs/directory.js';
import { hubRoutes } from './hubs/routes.js';
import { insightRoutes } from './insights/routes.js';
import { insuranceRoutes } from './insurance/routes.js';
import { resumeBlockedReason } from './insurance/watch.js';
import { mfaRoutes } from './mfa/routes.js';
import { mfaResetRoutes } from './mfa/reset-routes.js';
import { notificationRoutes } from './notifications/routes.js';
import { onboardingRoutes } from './onboarding/routes.js';
import { todayRoutes } from './operations/routes.js';
import { ownerProfileRoutes } from './owners/routes.js';
import { paymentRoutes } from './payments/routes.js';
import { payoutRoutes } from './payouts/routes.js';
import { postRoutes } from './posts/routes.js';
import { pricingRoutes } from './pricing/routes.js';
import { promoCodeRoutes } from './promocodes/routes.js';
import { promotionRoutes } from './promotions/routes.js';
import { pushRoutes } from './push/routes.js';
import { receiptRoutes } from './receipts/routes.js';
import { reportRoutes } from './reports/routes.js';
import { reviewRoutes } from './reviews/routes.js';
import { sitemapRoutes } from './sitemap/routes.js';
import { stuckRoutes } from './stuck/routes.js';
import { tripRoutes } from './trips/routes.js';
import { verificationRoutes } from './verification/routes.js';
import { visitorAddress } from './visitor.js';
import { supportRoutes } from './support/routes.js';

// Routes that need a confirmed email address before they can be used.
const EMAIL_CONFIRMED_ROUTES = new Set<string>([
  'POST /api/v1/verification/documents/:docType',
  'POST /api/v1/verification/submit',
]);

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // No logging while tests run; readable logs in development; JSON logs in production.
    logger:
      config.nodeEnv === 'test'
        ? false
        : config.isProduction
          ? true
          : {
              transport: {
                target: 'pino-pretty',
                options: { translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname' },
              },
            },
    trustProxy: config.isProduction,
    // Private calendar links carry a signed token that is longer than the default 100 characters.
    routerOptions: { maxParamLength: 600 },
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(rateLimit, { max: 200, timeWindow: '1 minute', keyGenerator: visitorAddress });
  await app.register(jwt, { secret: config.jwtSecret });
  await app.register(multipart, {
    limits: { fileSize: config.maxUploadBytes, files: 1, fields: 5 },
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!EMAIL_CONFIRMED_ROUTES.has(`${request.method} ${request.routeOptions.url ?? ''}`)) {
      return undefined;
    }
    const denied = await requireUser(request, reply);
    if (denied) {
      return denied;
    }
    if (!currentAccount(request).emailVerifiedAt) {
      return reply.code(403).send({
        error: 'Forbidden',
        message:
          'Please verify your email address first. We sent you a link when you signed up, and you can ask for a new one on your account page.',
      });
    }
    return undefined;
  });

  // A car whose insurance ended (or is missing) cannot be put back live by its owner.
  // It goes live again by itself when a renewal is approved.
  app.addHook('preHandler', async (request, reply) => {
    if (`${request.method} ${request.routeOptions.url ?? ''}` !== 'POST /api/v1/cars/:id/resume') {
      return undefined;
    }
    const denied = await requireUser(request, reply);
    if (denied) {
      return denied;
    }
    const { id } = request.params as { id?: string };
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return undefined;
    }
    const reason = await resumeBlockedReason(id, currentAccount(request).id);
    if (reason) {
      return reply.code(409).send({ error: 'Conflict', message: reason });
    }
    return undefined;
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) {
      request.log.error(error);
      return reply
        .code(500)
        .send({ error: 'Internal Server Error', message: 'Something went wrong' });
    }
    return reply.code(statusCode).send({ error: error.name, message: error.message });
  });

  await app.register(healthRoutes, { prefix: '/api/v1' });
  await app.register(authRoutes, { prefix: '/api/v1' });
  await app.register(sessionRoutes, { prefix: '/api/v1' });
  await app.register(accountRoutes, { prefix: '/api/v1' });
  await app.register(tripRoutes, { prefix: '/api/v1' });
  await app.register(pushRoutes, { prefix: '/api/v1' });
  await app.register(mfaRoutes, { prefix: '/api/v1' });
  await app.register(mfaResetRoutes, { prefix: '/api/v1' });
  await app.register(hubDirectoryRoutes, { prefix: '/api/v1' });
  await app.register(hubRoutes, { prefix: '/api/v1' });
  await app.register(verificationRoutes, { prefix: '/api/v1' });
  await app.register(adminUserRoutes, { prefix: '/api/v1' });
  await app.register(onboardingRoutes, { prefix: '/api/v1' });
  await app.register(ownerCarRoutes, { prefix: '/api/v1' });
  await app.register(carBlockRoutes, { prefix: '/api/v1' });
  await app.register(insuranceRoutes, { prefix: '/api/v1' });
  await app.register(pricingRoutes, { prefix: '/api/v1' });
  await app.register(insightRoutes, { prefix: '/api/v1' });
  await app.register(ownerProfileRoutes, { prefix: '/api/v1' });
  await app.register(publicCarRoutes, { prefix: '/api/v1' });
  await app.register(sitemapRoutes, { prefix: '/api/v1' });
  await app.register(alertRoutes, { prefix: '/api/v1' });
  await app.register(favouriteRoutes, { prefix: '/api/v1' });
  await app.register(adminCarRoutes, { prefix: '/api/v1' });
  await app.register(bookingRoutes, { prefix: '/api/v1' });
  await app.register(agreementRoutes, { prefix: '/api/v1' });
  await app.register(extensionRoutes, { prefix: '/api/v1' });
  await app.register(calendarRoutes, { prefix: '/api/v1' });
  await app.register(promoCodeRoutes, { prefix: '/api/v1' });
  await app.register(bookingMessageRoutes, { prefix: '/api/v1' });
  await app.register(bookingPhotoRoutes, { prefix: '/api/v1' });
  await app.register(receiptRoutes, { prefix: '/api/v1' });
  await app.register(paymentRoutes, { prefix: '/api/v1' });
  await app.register(adminBookingRoutes, { prefix: '/api/v1' });
  await app.register(payoutRoutes, { prefix: '/api/v1' });
  await app.register(reviewRoutes, { prefix: '/api/v1' });
  await app.register(reportRoutes, { prefix: '/api/v1' });
  await app.register(postRoutes, { prefix: '/api/v1' });
  await app.register(notificationRoutes, { prefix: '/api/v1' });
  await app.register(disputeRoutes, { prefix: '/api/v1' });
  await app.register(promotionRoutes, { prefix: '/api/v1' });
  await app.register(analyticsRoutes, { prefix: '/api/v1' });
  await app.register(stuckRoutes, { prefix: '/api/v1' });
  await app.register(todayRoutes, { prefix: '/api/v1' });
  await app.register(supportRoutes, { prefix: '/api/v1' });

  return app;
}

// File: backend/src/app.ts
// END OF FILE