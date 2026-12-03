// Project: Via Nostra
// File: backend/src/auth/authenticate.ts
// Purpose: Describes what a login token carries (the person, when it was issued and when
//          it ends, and for app logins the session it belongs to) and a simple login
//          check for routes that only need a valid token.

import '@fastify/jwt';
import type { FastifyReply, FastifyRequest } from 'fastify';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; exp?: number; iat?: number; sid?: string };
    user: { sub: string; exp?: number; iat?: number; sid?: string };
  }
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply | void> {
  try {
    await request.jwtVerify();
  } catch {
    return reply
      .code(401)
      .send({ error: 'Unauthorized', message: 'Missing or invalid access token' });
  }
}

// File: backend/src/auth/authenticate.ts
// END OF FILE