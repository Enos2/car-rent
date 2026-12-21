// Project: Via Nostra
// File: backend/src/sitemap/routes.ts
// Purpose: The list of public pages for search engines: every car that can be rented now (live, at
//          an active hub, from a verified owner) and every owner who has at least one, each with
//          the day it last changed. It gives only identifiers and dates: nothing private. The
//          website turns it into its sitemap.xml. The answer can be kept by caches for 10 minutes.

import type { FastifyInstance } from 'fastify';
import { pool } from '../db.js';

// A sitemap may hold 50,000 addresses; staying far below that keeps it fast.
const MAX_CARS = 5000;

export async function sitemapRoutes(app: FastifyInstance): Promise<void> {
  app.get('/sitemap', async (_request, reply) => {
    const cars = await pool.query<{ id: string; ownerId: string; updatedAt: Date }>(
      `SELECT c.id, c.owner_id AS "ownerId", c.updated_at AS "updatedAt"
       FROM cars c
       JOIN hubs h ON h.id = c.hub_id
       JOIN users u ON u.id = c.owner_id
       WHERE c.status = 'live' AND h.is_active = true
         AND u.is_active = true AND u.verification_status = 'verified'
       ORDER BY c.live_at DESC NULLS LAST, c.id
       LIMIT $1`,
      [MAX_CARS],
    );

    // An owner changed when their most recently changed car did.
    const owners = new Map<string, Date>();
    for (const car of cars.rows) {
      const seen = owners.get(car.ownerId);
      if (!seen || seen < car.updatedAt) {
        owners.set(car.ownerId, car.updatedAt);
      }
    }

    return reply.header('Cache-Control', 'public, max-age=600').send({
      cars: cars.rows.map((car) => ({ id: car.id, updatedAt: car.updatedAt })),
      owners: [...owners.entries()].map(([id, updatedAt]) => ({ id, updatedAt })),
    });
  });
}

// File: backend/src/sitemap/routes.ts
// END OF FILE