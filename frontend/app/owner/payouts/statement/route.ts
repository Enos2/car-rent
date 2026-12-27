// Project: Via Nostra
// File: frontend/app/owner/payouts/statement/route.ts
// Purpose: Lets a logged-in owner download the PDF of their monthly statement. It asks
//          the backend with the owner's login, so the backend decides who may have it,
//          and passes the file on. Nothing is stored or cached.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CURRENCY = /^[A-Za-z]{3}$/;

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const month = params.get('month') ?? '';
  const currency = (params.get('currency') ?? 'KES').toUpperCase();
  if (!MONTH.test(month) || !CURRENCY.test(currency)) {
    return new Response('Choose a month and a currency.', { status: 400 });
  }

  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }

  const upstream = await fetch(`${API_URL}/payouts/statement.pdf?month=${month}&currency=${currency}`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok || !upstream.body) {
    const body = (await upstream.json().catch(() => null)) as { message?: string } | null;
    const status = [400, 403].includes(upstream.status) ? upstream.status : 502;
    return new Response(body?.message ?? 'The statement is not available right now.', { status });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition':
        upstream.headers.get('content-disposition') ?? 'attachment; filename="via-nostra-statement.pdf"',
      'Cache-Control': 'private, no-store',
    },
  });
}

// File: frontend/app/owner/payouts/statement/route.ts
// END OF FILE