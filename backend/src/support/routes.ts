// Project: Via Nostra
// File: backend/src/support/routes.ts
// Purpose: Anyone, logged in or not, can send a message to support. Staff who handle support
//          list the messages, answer them by email or mark them resolved. The sender gets an email saying the
//          message arrived; it repeats nothing they typed, so the form cannot be used
//          to send other people text. Support agents and super admins are notified.
//          A logged-in person with a confirmed email sees their own messages and answers,
//          and is notified when we answer.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requirePermission, requireUser } from '../auth/guards.js';
import { pool } from '../db.js';
import { idParamSchema, paginationSchema, sendError, sendValidationError } from '../http.js';
import { sendEmail } from '../mail/mailer.js';
import { notifyMany } from '../notifications/service.js';

// The website's server sends every visitor's message, so the limit is per email address.
const MAX_PER_EMAIL_PER_DAY = 5;

const messageSchema = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(200),
  subject: z.string().trim().min(3).max(150),
  message: z.string().trim().min(10).max(3000),
});

const replySchema = z.strictObject({ reply: z.string().trim().min(2).max(3000) });

const listSchema = paginationSchema.extend({ status: z.enum(['open', 'resolved']).default('open') });

async function notifySupportStaff(subject: string): Promise<void> {
  const staff = await pool.query<{ id: string }>(
    `SELECT id FROM users
     WHERE is_active = true AND deleted_at IS NULL
       AND roles::text[] && ARRAY['support_agent', 'super_admin']::text[]`,
  );
  await notifyMany(
    staff.rows.map((row) => ({
      userId: row.id,
      kind: 'report',
      title: 'New support message',
      body: subject,
      link: '/admin/support',
    })),
  );
}

// Only an account that confirmed the address is told, so a stranger who signed up with
// someone else's address learns nothing.
async function notifySender(email: string): Promise<void> {
  const account = await pool.query<{ id: string }>(
    `SELECT id FROM users
     WHERE email = $1 AND email_verified_at IS NOT NULL AND is_active = true AND deleted_at IS NULL`,
    [email],
  );
  await notifyMany(
    account.rows.map((row) => ({
      userId: row.id,
      kind: 'report',
      title: 'We answered your message',
      body: 'Open your messages to read our answer.',
      link: '/account/support',
    })),
  );
}

export async function supportRoutes(app: FastifyInstance): Promise<void> {
  app.post('/support', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (request, reply) => {
    const body = messageSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const { name, email, subject, message } = body.data;
    const inserted = await pool.query(
      `INSERT INTO support_requests (name, email, subject, message)
       SELECT $1, $2, $3, $4
       WHERE (SELECT count(*) FROM support_requests
              WHERE email = $2 AND created_at > now() - interval '1 day') < $5`,
      [name, email.toLowerCase(), subject, message, MAX_PER_EMAIL_PER_DAY],
    );
    if (inserted.rowCount === 0) {
      return sendError(reply, 429, 'Too Many Requests', 'We already have your messages. Please wait for our answer.');
    }
    await notifySupportStaff(subject);
    await sendEmail({
      to: email.toLowerCase(),
      subject: 'We received your message - Via Nostra',
      text: [
        'Hello,',
        '',
        'We received your message and will answer by email.',
        'If you did not write to us, you can ignore this email.',
        '',
        'Via Nostra',
      ].join('\n'),
    });
    return reply.code(201).send({ received: true });
  });

  // Messages are matched by email address, so only a confirmed address may read them.
  app.get('/account/support', { preHandler: requireUser }, async (request, reply) => {
    const account = currentAccount(request);
    if (!account.emailVerifiedAt) {
      return sendError(reply, 403, 'Forbidden', 'Please confirm your email address first.');
    }
    const result = await pool.query(
      `SELECT id, subject, message, reply, created_at AS "createdAt", resolved_at AS "resolvedAt"
       FROM support_requests WHERE email = $1
       ORDER BY created_at DESC, id LIMIT 50`,
      [account.email.toLowerCase()],
    );
    return { items: result.rows };
  });

  app.get('/admin/support', { preHandler: requirePermission('support.handle') }, async (request, reply) => {
    const query = listSchema.safeParse(request.query);
    if (!query.success) {
      return sendValidationError(reply, query.error);
    }
    const { status, limit, offset } = query.data;
    const result = await pool.query(
      `SELECT id, name, email, subject, message, reply, created_at AS "createdAt", resolved_at AS "resolvedAt"
       FROM support_requests
       WHERE (resolved_at IS NOT NULL) = $1
       ORDER BY created_at, id LIMIT $2 OFFSET $3`,
      [status === 'resolved', limit, offset],
    );
    return { items: result.rows };
  });

  // Answering also resolves the message, so two people cannot answer it twice.
  app.post('/admin/support/:id/reply', { preHandler: requirePermission('support.handle') }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const body = replySchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const actor = currentAccount(request);
    const updated = await pool.query<{ email: string }>(
      `UPDATE support_requests SET reply = $3, resolved_at = now(), resolved_by = $2
       WHERE id = $1 AND resolved_at IS NULL RETURNING email`,
      [params.data.id, actor.id, body.data.reply],
    );
    const row = updated.rows[0];
    if (!row) {
      return sendError(reply, 404, 'Not Found', 'No open message was found');
    }
    await sendEmail({
      to: row.email,
      subject: 'Our answer to your message - Via Nostra',
      text: ['Hello,', '', body.data.reply, '', 'Via Nostra'].join('\n'),
    });
    await notifySender(row.email);
    await recordAudit({
      actorId: actor.id,
      action: 'support.replied',
      entityType: 'support_request',
      entityId: params.data.id,
      ip: request.ip,
    });
    return { sent: true };
  });

  app.post('/admin/support/:id/resolve', { preHandler: requirePermission('support.handle') }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) {
      return sendValidationError(reply, params.error);
    }
    const actor = currentAccount(request);
    const updated = await pool.query(
      `UPDATE support_requests SET resolved_at = now(), resolved_by = $2 WHERE id = $1 AND resolved_at IS NULL`,
      [params.data.id, actor.id],
    );
    if (updated.rowCount === 0) {
      return sendError(reply, 404, 'Not Found', 'No open message was found');
    }
    await recordAudit({
      actorId: actor.id,
      action: 'support.resolved',
      entityType: 'support_request',
      entityId: params.data.id,
      ip: request.ip,
    });
    return { resolved: true };
  });
}

// File: backend/src/support/routes.ts
// END OF FILE