// Project: Via Nostra
// File: frontend/app/account/export/route.ts
// Purpose: Lets a logged-in person download a copy of their data as a file. It asks the
//          backend with the person's login and passes the file on. Nothing is stored
//          or cached.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';

export async function GET(): Promise<Response> {
  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }

  const upstream = await fetch(`${API_URL}/account/export`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    return new Response('The download is not available right now. Please try again later.', {
      status: upstream.status === 429 ? 429 : 502,
    });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="via-nostra-my-data.json"',
      'Cache-Control': 'private, no-store',
    },
  });
}

// File: frontend/app/account/export/route.ts
// END OF FILE