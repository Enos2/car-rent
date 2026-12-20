// Project: Via Nostra
// File: backend/src/hubs/directory.ts
// Purpose: The public directory of hubs, where renters collect and return cars: every active
//          hub with its address, opening hours, phone, a link that opens it in Google Maps (the
//          exact point when the hub has coordinates, otherwise its address) and how many cars
//          can be rented there right now (live cars of verified owners). It can be narrowed to
//          one city. It needs no login and shows nothing about staff.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db.js';
import { sendValidationError } from '../http.js';

const querySchema = z.object({ city: z.string().trim().min(1).max(100).optional() });

type HubRow = {
  id: string;
  name: string;
  city: string;
  countryCode: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  openingHours: string | null;
  contactPhone: string | null;
  liveCars: number;
};

// A link that opens the hub in Google Maps.
export function mapUrlFor(hub: {
  latitude: number | null;
  longitude: number | null;
  name: string;
  address: string;
  city: string;
}): string {
  const place =
    hub.latitude !== null && hub.longitude !== null
      ? `${hub.latitude},${hub.longitude}`
      : `${hub.name}, ${hub.address}, ${hub.city}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

export async function hubDirectoryRoutes(app: FastifyInstance): Promise<void> {
  app.get('/hubs/directory', async (request, reply) => {
    const query = querySchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const params: unknown[] = [];
    let cityFilter = '';
    if (query.data.city) {
      params.push(query.data.city);
      cityFilter = `AND lower(h.city) = lower($${params.length})`;
    }
    const result = await pool.query<HubRow>(
      `SELECT h.id, h.name, h.city, h.country_code AS "countryCode", h.address,
              h.latitude::float8 AS latitude, h.longitude::float8 AS longitude,
              h.opening_hours AS "openingHours", h.contact_phone AS "contactPhone",
              (SELECT count(*)::int FROM cars c JOIN users u ON u.id = c.owner_id
               WHERE c.hub_id = h.id AND c.status = 'live'
                 AND u.is_active = true AND u.verification_status = 'verified') AS "liveCars"
       FROM hubs h
       WHERE h.is_active = true ${cityFilter}
       ORDER BY h.country_code, h.city, h.name`,
      params,
    );
    return {
      items: result.rows.map((hub) => ({ ...hub, mapUrl: mapUrlFor(hub) })),
    };
  });
}

// File: backend/src/hubs/directory.ts
// END OF FILE