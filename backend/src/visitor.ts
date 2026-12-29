// Project: Via Nostra
// File: backend/src/visitor.ts
// Purpose: Decides whose request limit a request counts against. The website's server calls
//          the API for all its visitors, so without this they would all share one limit. The
//          website says who the visitor is, and proves it is the website with a shared secret
//          (WEB_PROXY_SECRET, the same value in both). Anyone else is counted by their own
//          address, whatever they claim. The live server warns once if the secret is missing or
//          too short. The browser tests switch limits off with RATE_LIMITS=off, which the live
//          server ignores. Behind Cloudflare (as on Render), set VISITOR_IP_HEADER to
//          cf-connecting-ip so that direct callers are counted by their real address.

import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

const MIN_SECRET_LENGTH = 32;
let warned = false;

export function visitorAddress(request: FastifyRequest): string {
  // A new key for every request, so nothing is ever counted twice.
  if (process.env.RATE_LIMITS === 'off' && process.env.NODE_ENV !== 'production') {
    return randomUUID();
  }
  const secret = process.env.WEB_PROXY_SECRET;
  if (!warned && process.env.NODE_ENV === 'production' && (secret?.length ?? 0) < MIN_SECRET_LENGTH) {
    warned = true;
    request.log.warn(
      `WEB_PROXY_SECRET is missing or shorter than ${MIN_SECRET_LENGTH} characters. All website visitors may share one request limit.`,
    );
  }
  const given = request.headers['x-via-proxy-secret'];
  const visitor = request.headers['x-via-visitor-ip'];
  if (
    secret &&
    typeof given === 'string' &&
    typeof visitor === 'string' &&
    isIP(visitor) !== 0 &&
    timingSafeEqual(digest(given), digest(secret))
  ) {
    return visitor;
  }
  // A header the host's own proxy writes, which a caller cannot fake.
  const name = process.env.VISITOR_IP_HEADER;
  const real = name ? request.headers[name.toLowerCase()] : undefined;
  return typeof real === 'string' && isIP(real) !== 0 ? real : request.ip;
}

// File: backend/src/visitor.ts
// END OF FILE