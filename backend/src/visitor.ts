// Project: Via Nostra
// File: backend/src/visitor.ts
// Purpose: Decides whose request limit a request counts against. The website's server calls
//          the API for all its visitors, so without this they would all share one limit. The
//          website says who the visitor is, and proves it is the website with a shared secret
//          (WEB_PROXY_SECRET, the same value in both). Anyone else is counted by their own
//          address, whatever they claim.

import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

export function visitorAddress(request: FastifyRequest): string {
  const secret = process.env.WEB_PROXY_SECRET;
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
  return request.ip;
}

// File: backend/src/visitor.ts
// END OF FILE