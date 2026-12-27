// Project: Via Nostra
// File: frontend/app/bookings/[id]/calendar/route.ts
// Purpose: Lets a logged-in renter download the calendar file of a booking. It asks the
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

  const upstream = await fetch(`${API_URL}/bookings/${encodeURIComponent(id)}/calendar.ics`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    const status = upstream.status === 404 || upstream.status === 409 ? upstream.status : 502;
    return new Response('The calendar file is available once the booking is paid.', { status });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="via-nostra-booking.ics"',
      'Cache-Control': 'private, no-store',
    },
  });
}

// File: frontend/app/bookings/[id]/calendar/route.ts
// END OF FILE