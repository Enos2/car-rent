// Project: Via Nostra
// File: frontend/app/health/route.ts
// Purpose: The address an uptime monitor checks (/health). It answers 200 only when the
//          website can reach the API and the API can reach its database, otherwise 503.

export const dynamic = 'force-dynamic';

const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001/api/v1';

export async function GET(): Promise<Response> {
  let ready = false;
  try {
    const response = await fetch(`${API_URL}/ready`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    ready = response.ok;
  } catch {
    ready = false;
  }
  return Response.json(
    { status: ready ? 'ok' : 'unavailable' },
    { status: ready ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}

// File: frontend/app/health/route.ts
// END OF FILE