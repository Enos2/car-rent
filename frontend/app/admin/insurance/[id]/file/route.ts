// Project: Via Nostra
// File: frontend/app/admin/insurance/[id]/file/route.ts
// Purpose: Lets logged-in staff open the insurance document of a renewal. It asks the
//          backend with the person's login, so the backend decides who may see it and
//          records the opening in the audit log, and passes the file on without storing
//          or caching anything.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }

  const upstream = await fetch(`${API_URL}/admin/insurance-renewals/${encodeURIComponent(id)}/file`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    const status = upstream.status === 403 || upstream.status === 404 ? upstream.status : 502;
    return new Response('The document is not available.', { status });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// File: frontend/app/admin/insurance/[id]/file/route.ts
// END OF FILE