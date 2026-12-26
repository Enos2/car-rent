// Project: Via Nostra
// File: backend/src/support/retention.ts
// Purpose: Erases support messages a year after they were resolved, so names and email
//          addresses are not kept forever. Messages still waiting for an answer stay.

import { pool } from '../db.js';

export const KEEP_RESOLVED_DAYS = 365;

export async function purgeOldSupportMessages(): Promise<number> {
  const result = await pool.query(
    `DELETE FROM support_requests WHERE resolved_at < now() - make_interval(days => $1)`,
    [KEEP_RESOLVED_DAYS],
  );
  return result.rowCount ?? 0;
}

// File: backend/src/support/retention.ts
// END OF FILE