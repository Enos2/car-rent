// Project: Via Nostra
// File: backend/src/auth/session.ts
// Purpose: Creates a login token for a person. The token records when it was issued, so
//          it can be ended later by a password change, and, for an app login, which
//          device session it belongs to, so that one device can be ended on its own.

import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';

export function signSession(
  app: FastifyInstance,
  userId: string,
  sessionId?: string,
): { accessToken: string; expiresInSeconds: number } {
  const now = Math.floor(Date.now() / 1000);
  return {
    accessToken: app.jwt.sign({
      sub: userId,
      iat: now,
      exp: now + config.jwtExpiresInSeconds,
      ...(sessionId ? { sid: sessionId } : {}),
    }),
    expiresInSeconds: config.jwtExpiresInSeconds,
  };
}

// File: backend/src/auth/session.ts
// END OF FILE