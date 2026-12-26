// Project: Via Nostra
// File: frontend/app/disputes/[id]/files/[attachmentId]/route.ts
// Purpose: Delivers a dispute's evidence photo to the browser by asking the backend
//          for it with the visitor's login. Only the renter, the owner and support
//          staff can see it, and nothing is stored or cached publicly.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; attachmentId: string }> },
): Promise<Response> {
  const { id, attachmentId } = await context.params;
  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }

  const upstream = await fetch(
    `${API_URL}/disputes/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`,
    { headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` }, cache: 'no-store' },
  );
  if (!upstream.ok || !upstream.body) {
    return new Response('Not found', { status: 404 });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// File: frontend/app/disputes/[id]/files/[attachmentId]/route.ts
// END OF FILE