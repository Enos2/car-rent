// Project: Via Nostra
// File: backend/src/notifications/email.ts
// Purpose: Turns a notification into an email, when the person wants it: their email
//          must be confirmed, the account must be active, and the kind of notification
//          must be switched on in their email settings (security alerts always are).

import { config } from '../config.js';
import { pool } from '../db.js';
import { sendEmail } from '../mail/mailer.js';
import type { Email } from '../mail/mailer.js';
import { kindSpec } from './kinds.js';

export type NotificationEmailInput = {
  userId: string;
  kind: string;
  title: string;
  body: string;
  link?: string | null;
};

export function notificationMessage(
  to: string,
  firstName: string,
  input: { title: string; body: string; link?: string | null },
  locked: boolean,
): Email {
  const lines = [`Hello ${firstName},`, '', input.body];
  // Only links inside this website are added.
  if (input.link && input.link.startsWith('/') && !input.link.startsWith('//')) {
    lines.push('', `Open it here: ${config.appUrl}${input.link}`);
  }
  lines.push(
    '',
    locked
      ? 'This is a security message, so it is always sent.'
      : `You get this email because of your notification settings. Change them here: ${config.appUrl}/account/emails`,
    '',
    'Via Nostra',
  );
  return {
    to,
    subject: `Via Nostra: ${input.title.replace(/[\r\n]+/g, ' ').slice(0, 120)}`,
    text: lines.join('\n'),
  };
}

export async function emailNotification(input: NotificationEmailInput): Promise<void> {
  const spec = kindSpec(input.kind);
  if (!spec) {
    return;
  }

  const result = await pool.query<{
    email: string;
    firstName: string;
    verified: boolean;
    isActive: boolean;
    enabled: boolean | null;
  }>(
    `SELECT u.email, split_part(u.full_name, ' ', 1) AS "firstName",
            (u.email_verified_at IS NOT NULL) AS verified, u.is_active AS "isActive",
            p.email_enabled AS enabled
     FROM users u
     LEFT JOIN notification_preferences p ON p.user_id = u.id AND p.kind = $2
     WHERE u.id = $1`,
    [input.userId, input.kind],
  );
  const row = result.rows[0];
  if (!row || !row.isActive || !row.verified) {
    return;
  }

  const wanted = spec.locked || (row.enabled ?? spec.defaultOn);
  if (!wanted) {
    return;
  }
  await sendEmail(notificationMessage(row.email, row.firstName, input, spec.locked));
}

// File: backend/src/notifications/email.ts
// END OF FILE