// Project: Via Nostra
// File: backend/src/auth/routes.ts
// Purpose: The web addresses for signing up, logging in and viewing your own account:
//          POST /auth/register, POST /auth/login, POST /auth/mfa/verify and GET
//          /auth/me. Sign-up records the accepted terms and sends the email
//          confirmation link. Five wrong passwords lock an account for 15 minutes.
//          With two-factor login on, a correct password only starts a short challenge;
//          the login is given after the code. A phone that says which device it is
//          also gets a refresh token, which keeps it logged in.

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { issueToken } from '../accounts/tokens.js';
import { isUniqueViolation, sendError, sendValidationError } from '../http.js';
import { recordTermsAcceptance } from '../legal/terms.js';
import { sendEmail } from '../mail/mailer.js';
import { verifyEmailMessage } from '../mail/templates.js';
import { mfaRequiredFor } from '../mfa/policy.js';
import {
  bumpChallenge,
  closeChallenge,
  createChallenge,
  getMfaState,
  getOpenChallenge,
} from '../mfa/repository.js';
import { checkSecondFactor } from '../mfa/verify.js';
import {
  clearFailedLogins,
  createUser,
  findUserById,
  findUserWithPasswordByEmail,
  recordFailedLogin,
} from '../users/repository.js';
import type { User } from '../users/repository.js';
import { createSession } from './device-sessions.js';
import type { Device } from './device-sessions.js';
import { currentAccount, requireUser } from './guards.js';
import { hashPassword, verifyPassword } from './password.js';
import { permissionsFor } from './permissions.js';
import { deviceSchema, loginSchema, registerSchema } from './schemas.js';
import { signSession } from './session.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

const mfaVerifySchema = z.strictObject({
  mfaToken: z.string().min(20).max(100),
  code: z.string().trim().min(6).max(14),
  device: deviceSchema.optional(),
});

// Used so a login for an unknown email takes as long as a real one.
const dummyHash = await hashPassword('timing-protection-only');

// The safe view of a user that is sent to the website. Never includes the password.
async function toPublicUser(user: User) {
  const mfa = await getMfaState(user.id);
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    accountType: user.accountType,
    companyName: user.companyName,
    roles: user.roles,
    permissions: permissionsFor(user.roles),
    verificationStatus: user.verificationStatus,
    emailVerified: user.emailVerifiedAt !== null,
    mfaEnabled: mfa.enabled,
    mfaSetupRequired: mfaRequiredFor(user.roles) && !mfa.enabled,
    createdAt: user.createdAt,
  };
}

// The website sends no device and gets a plain login token. A phone says which device it
// is, and also gets a session and a refresh token, so it can stay logged in.
async function sessionFor(
  app: FastifyInstance,
  user: User,
  device: Device | undefined,
  ip: string,
) {
  const publicUser = await toPublicUser(user);
  if (!device) {
    return { ...signSession(app, user.id), user: publicUser };
  }
  const created = await createSession(user.id, device, ip);
  return {
    ...signSession(app, user.id, created.sessionId),
    refreshToken: created.refreshToken,
    sessionId: created.sessionId,
    user: publicUser,
  };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/auth/register',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = registerSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendValidationError(reply, parsed.error);
      }
      const input = parsed.data;

      try {
        const user = await createUser({
          email: input.email,
          passwordHash: await hashPassword(input.password),
          fullName: input.fullName,
          accountType: input.accountType,
          companyName: input.accountType === 'company' ? (input.companyName ?? null) : null,
          roles: [...new Set(input.roles)],
        });
        await recordTermsAcceptance(user.id);

        const token = await issueToken(user.id, 'email_verify');
        await sendEmail(verifyEmailMessage(user.email, user.fullName, token));

        return reply.code(201).send(await sessionFor(app, user, input.device, request.ip));
      } catch (error) {
        if (isUniqueViolation(error)) {
          return reply.code(409).send({
            error: 'Conflict',
            message: 'An account with this email already exists',
          });
        }
        throw error;
      }
    },
  );

  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = loginSchema.safeParse(request.body);
      if (!parsed.success) {
        return sendValidationError(reply, parsed.error);
      }

      const user = await findUserWithPasswordByEmail(parsed.data.email);
      const passwordMatches = await verifyPassword(
        parsed.data.password,
        user?.passwordHash ?? dummyHash,
      );

      if (user && user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        return reply.code(429).send({
          error: 'Too Many Requests',
          message:
            'Too many failed attempts. Please try again in a few minutes, or reset your password.',
        });
      }

      if (!user || !passwordMatches || !user.isActive) {
        if (user && user.isActive) {
          await recordFailedLogin(user.id, MAX_FAILED_LOGINS, LOCK_MINUTES);
        }
        return reply
          .code(401)
          .send({ error: 'Unauthorized', message: 'Invalid email or password' });
      }

      if (user.failedLogins > 0) {
        await clearFailedLogins(user.id);
      }

      // With two-factor login on, the password alone never gives a session.
      if ((await getMfaState(user.id)).enabled) {
        return { mfaRequired: true, mfaToken: await createChallenge(user.id) };
      }
      return sessionFor(app, user, parsed.data.device, request.ip);
    },
  );

  app.post(
    '/auth/mfa/verify',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = mfaVerifySchema.safeParse(request.body);
      if (!parsed.success) {
        return sendValidationError(reply, parsed.error);
      }

      const challenge = await getOpenChallenge(parsed.data.mfaToken);
      if (!challenge) {
        return sendError(reply, 401, 'Unauthorized', 'This login attempt expired. Please log in again');
      }
      const user = await findUserById(challenge.userId);
      if (!user || !user.isActive) {
        return sendError(reply, 401, 'Unauthorized', 'This login attempt expired. Please log in again');
      }

      if (!(await checkSecondFactor(user.id, parsed.data.code))) {
        await bumpChallenge(challenge.id);
        return sendError(reply, 401, 'Unauthorized', 'That code is not correct');
      }
      await closeChallenge(challenge.id);
      return sessionFor(app, user, parsed.data.device, request.ip);
    },
  );

  app.get('/auth/me', { preHandler: requireUser }, async (request) => ({
    user: await toPublicUser(currentAccount(request)),
  }));
}

// File: backend/src/auth/routes.ts
// END OF FILE