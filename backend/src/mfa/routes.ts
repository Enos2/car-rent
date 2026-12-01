// Project: Via Nostra
// File: backend/src/mfa/routes.ts
// Purpose: The web addresses for managing two-factor login: see its status, start
//          setting it up (a QR code and key for the authenticator app), turn it on by
//          proving a code works (this shows the recovery codes once), and turn it off.
//          Staff cannot turn it off when it is required.

import type { FastifyInstance } from 'fastify';
import * as QRCodeModule from 'qrcode';
import { z } from 'zod';
import { recordAudit } from '../audit/audit.js';
import { currentAccount, requireUser } from '../auth/guards.js';
import { verifyPassword } from '../auth/password.js';
import { signSession } from '../auth/session.js';
import { sendError, sendValidationError } from '../http.js';
import { notify } from '../notifications/service.js';
import { findUserWithPasswordById } from '../users/repository.js';
import { decryptSecret, encryptSecret } from './crypto.js';
import { mfaRequiredFor } from './policy.js';
import { generateRecoveryCodes, hashRecoveryCode } from './recovery.js';
import {
  disableMfa,
  enableMfa,
  getMfaState,
  getSecretRecord,
  savePendingSecret,
} from './repository.js';
import { newSecret, otpauthUrl, verifyTotp } from './totp.js';
import { checkSecondFactor } from './verify.js';

type QrApi = { toDataURL: (text: string, options?: { margin?: number; width?: number }) => Promise<string> };
const QRCode: QrApi =
  (QRCodeModule as unknown as { default?: QrApi }).default ?? (QRCodeModule as unknown as QrApi);

const enableSchema = z.strictObject({
  code: z.string().trim().regex(/^\d{6}$/, 'must be the 6 digits shown in your app'),
});

const disableSchema = z.strictObject({
  password: z.string().min(1).max(64),
  code: z.string().trim().min(6).max(14),
});

export async function mfaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/account/mfa', { preHandler: requireUser }, async (request) => {
    const account = currentAccount(request);
    const state = await getMfaState(account.id);
    return {
      enabled: state.enabled,
      pending: state.pending,
      recoveryCodesLeft: state.recoveryCodesLeft,
      required: mfaRequiredFor(account.roles),
    };
  });

  app.post(
    '/account/mfa/setup',
    { preHandler: requireUser, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } },
    async (request, reply) => {
      const account = currentAccount(request);
      if ((await getMfaState(account.id)).enabled) {
        return sendError(reply, 409, 'Conflict', 'Two-factor login is already on');
      }
      const secret = newSecret();
      if (!(await savePendingSecret(account.id, encryptSecret(secret)))) {
        return sendError(reply, 409, 'Conflict', 'Two-factor login is already on');
      }
      const url = otpauthUrl(account.email, secret);
      return {
        secret,
        otpauthUrl: url,
        qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 220 }),
      };
    },
  );

  app.post(
    '/account/mfa/enable',
    { preHandler: requireUser, config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = enableSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      const record = await getSecretRecord(account.id);
      if (!record.secretEnc || record.enabledAt) {
        return sendError(reply, 409, 'Conflict', 'Start the setup first');
      }

      const step = verifyTotp(decryptSecret(record.secretEnc), body.data.code);
      if (step === null) {
        return sendError(
          reply,
          400,
          'Bad Request',
          'That code is not correct. Wait for the next code in your app and try again, and check that the time on your phone is automatic.',
        );
      }

      const recoveryCodes = generateRecoveryCodes();
      if (!(await enableMfa(account.id, step, recoveryCodes.map(hashRecoveryCode)))) {
        return sendError(reply, 409, 'Conflict', 'Start the setup first');
      }
      await recordAudit({
        actorId: account.id,
        action: 'account.mfa_enabled',
        entityType: 'user',
        entityId: account.id,
        ip: request.ip,
      });
      await notify({
        userId: account.id,
        kind: 'security',
        title: 'Two-factor login is on',
        body: 'Every other device was logged out. Keep your recovery codes somewhere safe.',
        link: '/account/security',
      });
      return { recoveryCodes, ...signSession(app, account.id) };
    },
  );

  app.post(
    '/account/mfa/disable',
    { preHandler: requireUser, config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } },
    async (request, reply) => {
      const body = disableSchema.safeParse(request.body);
      if (!body.success) {
        return sendValidationError(reply, body.error);
      }
      const account = currentAccount(request);
      if (mfaRequiredFor(account.roles)) {
        return sendError(reply, 403, 'Forbidden', 'Staff accounts must keep two-factor login on');
      }
      const withPassword = await findUserWithPasswordById(account.id);
      if (!withPassword || !(await verifyPassword(body.data.password, withPassword.passwordHash))) {
        return sendError(reply, 400, 'Bad Request', 'Your password is not correct');
      }
      if (!(await checkSecondFactor(account.id, body.data.code))) {
        return sendError(reply, 400, 'Bad Request', 'That code is not correct');
      }

      await disableMfa(account.id);
      await recordAudit({
        actorId: account.id,
        action: 'account.mfa_disabled',
        entityType: 'user',
        entityId: account.id,
        ip: request.ip,
      });
      await notify({
        userId: account.id,
        kind: 'security',
        title: 'Two-factor login was turned off',
        body: 'If this was not you, change your password right away.',
        link: '/account/settings',
      });
      return signSession(app, account.id);
    },
  );
}

// File: backend/src/mfa/routes.ts
// END OF FILE