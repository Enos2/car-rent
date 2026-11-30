// Project: Via Nostra
// File: backend/src/accounts/routes.ts
// Purpose: The web addresses for account security and privacy: confirm your email,
//          forgot and reset password, view and edit your profile, change your
//          password, log out everywhere, download your data, and delete your account.

import type { FastifyInstance } from 'fastify';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requireUser } from '../auth/guards.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { isStaff } from '../auth/permissions.js';
import { signSession } from '../auth/session.js';
import { sendError, sendValidationError } from '../http.js';
import { sendEmail } from '../mail/mailer.js';
import {
  accountDeletedMessage,
  passwordChangedMessage,
  passwordResetMessage,
  verifyEmailMessage,
} from '../mail/templates.js';
import { deleteFile } from '../storage/files.js';
import {
  findUserById,
  findUserByEmail,
  findUserWithPasswordById,
  markEmailVerified,
  revokeSessions,
  setPassword,
  updateProfile,
} from '../users/repository.js';
import type { User } from '../users/repository.js';
import { anonymizeAccount, exportUserData, getDeletionBlockers } from './data.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  forgotSchema,
  profileSchema,
  resetSchema,
  verifyEmailSchema,
} from './schemas.js';
import { consumeToken, issueToken } from './tokens.js';

function toProfile(user: User) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    emailVerified: user.emailVerifiedAt !== null,
    accountType: user.accountType,
    companyName: user.companyName,
    roles: user.roles,
    isStaff: isStaff(user.roles),
    verificationStatus: user.verificationStatus,
    createdAt: user.createdAt,
  };
}

const BAD_LINK = 'This link is invalid or has expired. Please ask for a new one';

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  // ----- Confirm your email -----

  app.post(
    '/auth/verify-email/send',
    { preHandler: requireUser, config: { rateLimit: { max: 3, timeWindow: '1 hour' } } },
    async (request) => {
      const account = currentAccount(request);
      if (account.emailVerifiedAt) {
        return { alreadyVerified: true };
      }
      const token = await issueToken(account.id, 'email_verify');
      await sendEmail(verifyEmailMessage(account.email, account.fullName, token));
      return { sent: true };
    },
  );

  app.post(
    '/auth/verify-email',
    { config: { rateLimit: { max: 20, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const body = verifyEmailSchema.safeParse(request.body);
      if (!body.success) {
        return sendError(reply, 400, 'Bad Request', BAD_LINK);
      }
      const userId = await consumeToken(body.data.token, 'email_verify');
      if (!userId) {
        return sendError(reply, 400, 'Bad Request', BAD_LINK);
      }
      await markEmailVerified(userId);
      return { ok: true };
    },
  );

  // ----- Forgot and reset password -----

  // Always answers the same way, so nobody can find out which emails have accounts.
  app.post(
    '/auth/forgot-password',
    { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = forgotSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const user = await findUserByEmail(body.data.email);
      if (user && user.isActive) {
        const token = await issueToken(user.id, 'password_reset');
        await sendEmail(passwordResetMessage(user.email, user.fullName, token));
      }
      return { ok: true };
    },
  );

  app.post(
    '/auth/reset-password',
    { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const body = resetSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const userId = await consumeToken(body.data.token, 'password_reset');
      const user = userId ? await findUserById(userId) : null;
      if (!userId || !user || !user.isActive) {
        return sendError(reply, 400, 'Bad Request', BAD_LINK);
      }

      // This also ends every old session and lifts any account lock.
      await setPassword(userId, await hashPassword(body.data.password));
      await markEmailVerified(userId);
      await recordAudit({
        actorId: userId,
        action: 'account.password_reset',
        entityType: 'user',
        entityId: userId,
        ip: request.ip,
      });
      await sendEmail(passwordChangedMessage(user.email, user.fullName));
      return { ok: true };
    },
  );

  // ----- Your profile -----

  app.get('/account/profile', { preHandler: requireUser }, async (request) => ({
    profile: toProfile(currentAccount(request)),
  }));

  app.patch('/account/profile', { preHandler: requireUser }, async (request, reply) => {
    const body = profileSchema.safeParse(request.body);
    if (!body.success) {
      return sendValidationError(reply, body.error);
    }
    const updated = await updateProfile(currentAccount(request).id, {
      ...(body.data.fullName !== undefined ? { fullName: body.data.fullName } : {}),
      ...(body.data.phone !== undefined ? { phone: body.data.phone === '' ? null : body.data.phone } : {}),
    });
    if (!updated) {
      return sendError(reply, 404, 'Not Found', 'Account not found');
    }
    return { profile: toProfile(updated) };
  });

  // ----- Passwords and sessions -----

  app.post(
    '/account/change-password',
    { preHandler: requireUser, config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = changePasswordSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      const withPassword = await findUserWithPasswordById(account.id);
      const matches =
        withPassword !== null &&
        (await verifyPassword(body.data.currentPassword, withPassword.passwordHash));
      if (!matches) {
        return sendError(reply, 400, 'Bad Request', 'Your current password is not correct');
      }

      // Every other device is logged out; this device gets a fresh session below.
      await setPassword(account.id, await hashPassword(body.data.newPassword));
      await recordAudit({
        actorId: account.id,
        action: 'account.password_changed',
        entityType: 'user',
        entityId: account.id,
        ip: request.ip,
      });
      await sendEmail(passwordChangedMessage(account.email, account.fullName));
      return signSession(app, account.id);
    },
  );

  app.post('/account/logout-everywhere', { preHandler: requireUser }, async (request) => {
    await revokeSessions(currentAccount(request).id);
    return { ok: true };
  });

  // ----- Your data -----

  app.get(
    '/account/export',
    { preHandler: requireUser, config: { rateLimit: { max: 3, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const data = await exportUserData(currentAccount(request));
      return reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="via-nostra-my-data.json"')
        .header('Cache-Control', 'private, no-store')
        .send(JSON.stringify(data, null, 2));
    },
  );

  app.post(
    '/account/delete',
    { preHandler: requireUser, config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = deleteAccountSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      const withPassword = await findUserWithPasswordById(account.id);
      const matches =
        withPassword !== null && (await verifyPassword(body.data.password, withPassword.passwordHash));
      if (!matches) {
        return sendError(reply, 400, 'Bad Request', 'Your password is not correct');
      }

      const blockers = await getDeletionBlockers(account.id, account.roles);
      if (blockers.length > 0) {
        return reply.code(409).send({
          error: 'Cannot delete yet',
          message: 'Please finish these things first',
          problems: blockers,
        });
      }

      const files = await anonymizeAccount(account.id);
      for (const key of files) {
        await deleteFile(key).catch(() => undefined);
      }
      await recordAudit({
        actorId: account.id,
        action: 'account.deleted',
        entityType: 'user',
        entityId: account.id,
        ip: request.ip,
      });
      await sendEmail(accountDeletedMessage(account.email, account.fullName));
      return { ok: true };
    },
  );
}

// File: backend/src/accounts/routes.ts
// END OF FILE