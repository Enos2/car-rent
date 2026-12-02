// Project: Via Nostra
// File: backend/src/health/ready.ts
// Purpose: Decides whether the API is ready to receive customers' requests: the
//          database must answer, and every database table change must have been
//          applied. Hosting services call this before sending traffic to a new
//          copy of the server.

import { readdir } from 'node:fs/promises';
import { pool } from '../db.js';

export type ReadyReport = {
  ready: boolean;
  database: 'up' | 'down';
  migrations: 'up_to_date' | 'behind' | 'unknown';
  pendingMigrations: number;
};

export async function checkReadiness(): Promise<ReadyReport> {
  try {
    await pool.query('SELECT 1');
  } catch {
    return { ready: false, database: 'down', migrations: 'unknown', pendingMigrations: 0 };
  }

  try {
    const directory = new URL('../../migrations/', import.meta.url);
    const files = (await readdir(directory)).filter((file) => file.endsWith('.sql'));
    const applied = await pool.query<{ name: string }>('SELECT name FROM schema_migrations');
    const done = new Set(applied.rows.map((row) => row.name));
    const pending = files.filter((file) => !done.has(file)).length;
    return {
      ready: pending === 0,
      database: 'up',
      migrations: pending === 0 ? 'up_to_date' : 'behind',
      pendingMigrations: pending,
    };
  } catch {
    return { ready: false, database: 'up', migrations: 'unknown', pendingMigrations: 0 };
  }
}

// File: backend/src/health/ready.ts
// END OF FILE