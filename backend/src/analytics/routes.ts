// Project: Via Nostra
// File: backend/src/analytics/routes.ts
// Purpose: The web addresses for staff analytics and CSV exports. Anyone who can read
//          bookings sees the booking numbers; only finance staff see the money and can
//          download exports (ledger, payouts, bookings, and payments with their M-Pesa
//          codes). Every download is recorded in the audit log.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission } from '../auth/guards.js';
import { hasPermission } from '../auth/permissions.js';
import { daysBetween } from '../bookings/rules.js';
import { toCsv } from '../exports/csv.js';
import { sendError, sendValidationError } from '../http.js';
import { buildExport, getAnalytics } from './repository.js';

const analyticsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

const exportParams = z.object({ kind: z.enum(['ledger', 'payouts', 'bookings', 'payments']) });

const exportQuery = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((query) => query.from <= query.to, {
    path: ['to'],
    message: 'must not be before the start date',
  })
  .refine((query) => daysBetween(query.from, query.to) <= 366, {
    path: ['to'],
    message: 'The range can be at most one year',
  });

export async function analyticsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/admin/analytics', { preHandler: requirePermission('bookings.read') }, async (request, reply) => {
    const query = analyticsQuery.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const includeMoney = hasPermission(currentAccount(request).roles, 'finance.read');
    return getAnalytics(query.data.days, includeMoney);
  });

  app.get(
    '/admin/exports/:kind',
    {
      preHandler: requirePermission('finance.read'),
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const params = exportParams.safeParse(request.params);
      if (!params.success) {
        return sendValidationError(reply, params.error);
      }
      const query = exportQuery.safeParse(request.query);
      if (!query.success) {
        return sendValidationError(reply, query.error);
      }

      const { headers, rows, truncated } = await buildExport(params.data.kind, query.data.from, query.data.to);
      if (truncated) {
        return sendError(
          reply,
          400,
          'Bad Request',
          'That range has too many rows for one file. Choose a shorter range',
        );
      }

      await recordAudit({
        actorId: currentAccount(request).id,
        action: 'export.downloaded',
        entityType: 'export',
        entityId: params.data.kind,
        metadata: { from: query.data.from, to: query.data.to, rows: rows.length },
        ip: request.ip,
      });

      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header(
          'Content-Disposition',
          `attachment; filename="via-nostra-${params.data.kind}-${query.data.from}-to-${query.data.to}.csv"`,
        )
        .header('Cache-Control', 'private, no-store')
        .header('X-Content-Type-Options', 'nosniff')
        .send(toCsv(headers, rows));
    },
  );
}

// File: backend/src/analytics/routes.ts
// END OF FILE