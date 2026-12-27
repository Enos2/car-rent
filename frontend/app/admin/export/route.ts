// Project: Via Nostra
// File: frontend/app/admin/export/route.ts
// Purpose: Lets finance staff download a CSV export (ledger, payouts, bookings, or
//          payments with their M-Pesa codes). It asks the backend for the file with the
//          staff member's login, so the backend decides who may have it and records the
//          download. Nothing is stored or cached.

import { getToken } from '@/lib/session';
import { visitorHeaders } from '@/lib/visitor';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';
const KINDS = new Set(['ledger', 'payouts', 'bookings', 'payments']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const kind = params.get('kind') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  if (!KINDS.has(kind) || !DATE.test(from) || !DATE.test(to)) {
    return new Response('Choose what to export and a date range.', { status: 400 });
  }

  const token = await getToken();
  if (!token) {
    return new Response('Please log in', { status: 401 });
  }

  const upstream = await fetch(`${API_URL}/admin/exports/${kind}?from=${from}&to=${to}`, {
    headers: { ...(await visitorHeaders()), Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok) {
    const body = (await upstream.json().catch(() => null)) as { message?: string } | null;
    const status = upstream.status === 403 || upstream.status === 400 ? upstream.status : 502;
    return new Response(body?.message ?? 'The export is not available right now.', { status });
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition':
        upstream.headers.get('content-disposition') ?? 'attachment; filename="via-nostra-export.csv"',
      'Cache-Control': 'private, no-store',
    },
  });
}

// File: frontend/app/admin/export/route.ts
// END OF FILE