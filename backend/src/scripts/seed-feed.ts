// Project: Via Nostra
// File: backend/src/scripts/seed-feed.ts
// Purpose: Adds demo promotions to the demo cars so the home feed has something to
//          show. Run after the demo data exists: npm run seed-feed. Never runs in
//          production.

import { config } from '../config.js';
import { pool } from '../db.js';

if (config.isProduction) {
  console.error('Refusing to create demo data when NODE_ENV=production.');
  process.exit(1);
}

const PROMOS: Array<[string, string]> = [
  ['Weekend getaway, ready to go', 'Clean, fuelled-up and ideal for a trip out of town.'],
  ['Family-friendly and spacious', 'Plenty of room for bags, kids and everything else.'],
  ['Easy to park, easy on fuel', 'The smart choice for getting around the city.'],
  ['Quiet, smooth and electric', 'Skip the fuel stops and glide through town.'],
  ['Big adventures start here', 'A tough 4x4 for long trips and rough roads.'],
  ['Modern comfort for any journey', 'Smooth hybrid driving, great for business and leisure.'],
];

try {
  const cars = await pool.query<{ id: string; ownerId: string }>(
    `SELECT c.id, c.owner_id AS "ownerId"
     FROM cars c JOIN users u ON u.id = c.owner_id
     WHERE c.status = 'live' AND u.email LIKE '%@demo.vianostra.test'
       AND NOT EXISTS (
         SELECT 1 FROM promotions p
         WHERE p.car_id = c.id AND p.status = 'active' AND p.expires_at > now())
     ORDER BY c.created_at
     LIMIT 6`,
  );

  if (cars.rows.length === 0) {
    console.log('No demo cars need a promotion. Nothing was changed.');
  } else {
    for (const [index, car] of cars.rows.entries()) {
      const [headline, body] = PROMOS[index % PROMOS.length] ?? ['Available now', ''];
      await pool.query(
        `INSERT INTO promotions (car_id, owner_id, headline, body, expires_at, created_at)
         VALUES ($1, $2, $3, $4, now() + interval '14 days', now() - make_interval(hours => $5::int))`,
        [car.id, car.ownerId, headline, body, index * 6],
      );
    }
    console.log(`Created ${cars.rows.length} demo promotions.`);
  }
} finally {
  await pool.end();
}

// File: backend/src/scripts/seed-feed.ts
// END OF FILE