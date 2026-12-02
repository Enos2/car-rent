// Project: Via Nostra
// File: backend/src/health/routes.ts
// Purpose: Provides GET /health (is the server running and can it reach the database)
//          and GET /ready (is it ready to receive customers: the database answers and
//          every database change is applied), so a hosting service can start, stop and
//          replace copies of the server safely. Neither gives away any settings.

import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';
import { checkReadiness } from './ready.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_request, reply) => {
    let database = 'down';
    try {
      await pool.query('SELECT 1');
      database = 'up';
    } catch (error) {
      app.log.error(error);
    }

    const healthy = database === 'up';
    return reply.code(healthy ? 200 : 503).send({
      status: healthy ? 'ok' : 'degraded',
      service: 'vianostra-api',
      database,
      time: new Date().toISOString(),
    });
  });

  app.get('/ready', async (_request, reply) => {
    const report = await checkReadiness();
    return reply.code(report.ready ? 200 : 503).send(report);
  });
}

// File: backend/src/health/routes.ts
// END OF FILE