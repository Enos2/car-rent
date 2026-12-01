// Project: Via Nostra
// File: backend/src/scripts/reset-mfa.ts
// Purpose: One-time command for the server owner: turns off two-factor login for an
//          account whose phone and recovery codes are lost, and ends its sessions. The
//          person sets it up again at their next login. Run:
//          npm run reset-mfa -- someone@example.com

import { pool } from '../db.js';
import { disableMfa } from '../mfa/repository.js';

const email = process.argv[2]?.trim().toLowerCase();

if (!email) {
  console.error('Usage: npm run reset-mfa -- someone@example.com');
  process.exit(1);
}

try {
  const found = await pool.query<{ id: string }>(`SELECT id FROM users WHERE lower(email) = $1`, [email]);
  const id = found.rows[0]?.id;
  if (!id) {
    console.error(`No account found for ${email}.`);
    process.exitCode = 1;
  } else {
    await disableMfa(id);
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity_type, entity_id, metadata)
       VALUES (NULL, 'account.mfa_reset', 'user', $1, $2)`,
      [id, JSON.stringify({ via: 'reset-mfa script' })],
    );
    console.log(`Two-factor login was reset for ${email}. They set it up again at their next login.`);
  }
} finally {
  await pool.end();
}

// File: backend/src/scripts/reset-mfa.ts
// END OF FILE