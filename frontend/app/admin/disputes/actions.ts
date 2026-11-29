// Project: Via Nostra
// File: frontend/app/admin/disputes/actions.ts
// Purpose: The server-side logic for the support team's decision on a dispute. Both
//          people are told the decision and the written reasons.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function resolveDisputeAction(formData: FormData): Promise<void> {
  const id = field(formData, 'id');
  await runApiAction({
    path: `/admin/disputes/${encodeURIComponent(id)}/resolve`,
    body: {
      outcome: field(formData, 'outcome'),
      resolution: field(formData, 'resolution'),
    },
    back: `/admin/disputes/${encodeURIComponent(id)}`,
    notice: 'Dispute resolved. Both people were told.',
  });
}

// File: frontend/app/admin/disputes/actions.ts
// END OF FILE