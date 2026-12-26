// Project: Via Nostra
// File: frontend/app/admin/bookings/[id]/photos/[photoId]/route.ts
// Purpose: Shows one condition photo to logged-in staff. It asks the backend with the
//          person's login, so the backend decides who may see it, and passes the picture on
//          without storing it.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string; photoId: string }> },
): Promise<Response> {
  const { id, photoId } = await context.params;
  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }
  const upstream = await fetch(
    `${API_URL}/admin/bookings/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`,
    { headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` }, cache: 'no-store' },
  );
  if (!upstream.ok || !upstream.body) {
    return new Response('The photo is not available.', { status: upstream.status === 403 || upstream.status === 404 ? upstream.status : 502 });
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// File: frontend/app/admin/bookings/[id]/photos/[photoId]/route.ts
// END OF FILE