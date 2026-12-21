// Project: Via Nostra
// File: backend/src/onboarding/routes.ts
// Purpose: The web address of an owner's "getting started" checklist: where they are on the way to
//          having a car live, with the next step to take. Only owners have one. It reads the
//          owner's email confirmation, identity check and cars, and gives only what the owner
//          already knows about themselves.

import type { FastifyInstance } from 'fastify';
import { currentAccount, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { sendError } from '../http.js';
import { buildChecklist } from './checklist.js';
import type { ChecklistCar } from './checklist.js';

export async function onboardingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/owner/checklist', { preHandler: requireUser }, async (request, reply) => {
    const account = currentAccount(request);
    if (!account.roles.includes('owner')) {
      return sendError(reply, 403, 'Forbidden', 'Only owner accounts have a checklist');
    }

    const [user, cars] = await Promise.all([
      pool.query<{ verification: string }>(`SELECT verification_status::text AS verification FROM users WHERE id = $1`, [account.id]),
      pool.query<ChecklistCar>(
        `SELECT c.id, c.make, c.model, c.status::text AS status, h.name AS "hubName",
                c.rejection_reason AS "rejectionReason",
                COALESCE((SELECT array_agg(d.doc_type::text) FROM car_documents d WHERE d.car_id = c.id), ARRAY[]::text[]) AS documents,
                (SELECT count(*)::int FROM car_photos p WHERE p.car_id = c.id AND p.kind = 'listing') AS photos
         FROM cars c LEFT JOIN hubs h ON h.id = c.hub_id
         WHERE c.owner_id = $1 AND c.status <> 'retired'`,
        [account.id],
      ),
    ]);

    return buildChecklist({
      emailConfirmed: Boolean(account.emailVerifiedAt),
      verification: user.rows[0]?.verification ?? 'unverified',
      cars: cars.rows,
    });
  });
}

// File: backend/src/onboarding/routes.ts
// END OF FILE