// Project: Via Nostra
// File: frontend/app/bookings/[id]/receipt/route.ts
// Purpose: Lets a logged-in renter download the PDF receipt of a booking. It asks the
//          backend with the person's login, so the backend decides who may have it, and
//          passes the file on. Nothing is stored or cached.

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

  const upstream = await fetch(`${API_URL}/bookings/${encodeURIComponent(id)}/receipt.pdf`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    const body = (await upstream.json().catch(() => null)) as { message?: string } | null;
    const status = upstream.status === 404 || upstream.status === 409 ? upstream.status : 502;
    return new Response(body?.message ?? 'The receipt is not available right now.', { status });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': upstream.headers.get('content-disposition') ?? 'attachment; filename="via-nostra-receipt.pdf"',
      'Cache-Control': 'private, no-store',
    },
  });
}

// File: frontend/app/bookings/[id]/receipt/route.ts
// END OF FILE