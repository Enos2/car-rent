// Project: Via Nostra
// File: backend/src/notifications/preferences.ts
// Purpose: Reads and saves each person's email settings: which kinds of notification
//          they also want by email. Anything they have not chosen uses the default.

import { pool } from '../db.js';
import { EMAIL_KINDS } from './kinds.js';

export type EmailPreference = {
  kind: string;
  label: string;
  description: string;
  locked: boolean;
  emailEnabled: boolean;
};

export async function getEmailPreferences(userId: string): Promise<EmailPreference[]> {
  const result = await pool.query<{ kind: string; emailEnabled: boolean }>(
    `SELECT kind, email_enabled AS "emailEnabled" FROM notification_preferences WHERE user_id = $1`,
    [userId],
  );
  const saved = new Map(result.rows.map((row) => [row.kind, row.emailEnabled]));
  return EMAIL_KINDS.map((spec) => ({
    kind: spec.kind,
    label: spec.label,
    description: spec.description,
    locked: spec.locked,
    emailEnabled: spec.locked ? true : (saved.get(spec.kind) ?? spec.defaultOn),
  }));
}

export async function saveEmailPreferences(
  userId: string,
  changes: Record<string, boolean>,
): Promise<void> {
  for (const [kind, enabled] of Object.entries(changes)) {
    await pool.query(
      `INSERT INTO notification_preferences (user_id, kind, email_enabled)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, kind) DO UPDATE SET email_enabled = EXCLUDED.email_enabled`,
      [userId, kind, enabled],
    );
  }
}

// File: backend/src/notifications/preferences.ts
// END OF FILE