// Project: Via Nostra
// File: frontend/app/trips/download/route.ts
// Purpose: Lets a logged-in renter download their trips of a year as a CSV file, for an expense
//          claim. It asks the backend with the person's login, so the backend decides who may have
//          it, and passes the file on. Nothing is stored or cached.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';

export async function GET(request: Request): Promise<Response> {
  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }
  const year = new URL(request.url).searchParams.get('year') ?? '';
  const upstream = await fetch(`${API_URL}/account/trips.csv${/^\d{4}$/.test(year) ? `?year=${year}` : ''}`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    return new Response('Your trips file is not available.', { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': upstream.headers.get('content-disposition') ?? 'attachment; filename="via-nostra-trips.csv"',
      'Cache-Control': 'private, no-store',
    },
  });
}

// File: frontend/app/trips/download/route.ts
// END OF FILE