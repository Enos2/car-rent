// Project: Via Nostra
// File: frontend/app/disputes/[id]/page.tsx
// Purpose: One dispute for the renter or the owner: the claim, the evidence, the
//          conversation with the other person and our support team, and the decision.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import DisputeThread from '@/components/DisputeThread';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import type { DisputeDetail } from '@/lib/engage';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Dispute' };

export default async function DisputePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token } = await requireUser();

  const result = await apiRequest<DisputeDetail>(`/disputes/${encodeURIComponent(id)}`, { token });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) {
      notFound();
    }
    return (
      <div className="container page">
        <div className="alert">{result.error.message}</div>
      </div>
    );
  }

  return (
    <div className="container page" style={{ maxWidth: 820 }}>
      <p className="hint">
        <Link href="/disputes">&larr; Disputes</Link>
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <DisputeThread data={result.data} back={`/disputes/${id}`} />
    </div>
  );
}

// File: frontend/app/disputes/[id]/page.tsx
// END OF FILE