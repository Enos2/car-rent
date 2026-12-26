// Project: Via Nostra
// File: frontend/lib/visitor.ts
// Purpose: Tells the backend which visitor a call is made for, so each visitor has their own
//          request limit. Server side only. Needs WEB_PROXY_SECRET, the same as the backend's.

import { unstable_rethrow } from 'next/navigation';
import { headers } from 'next/headers';

export async function visitorHeaders(): Promise<Record<string, string>> {
  const secret = process.env.WEB_PROXY_SECRET;
  if (!secret) {
    return {};
  }
  try {
    // The last address in the list is the one added by the host's own proxy, which a
    // visitor cannot fake.
    const address = (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim();
    return address ? { 'x-via-proxy-secret': secret, 'x-via-visitor-ip': address } : {};
  } catch (error) {
    unstable_rethrow(error);
    return {};
  }
}

// File: frontend/lib/visitor.ts
// END OF FILE