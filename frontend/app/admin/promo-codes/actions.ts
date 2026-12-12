// Project: Via Nostra
// File: frontend/app/admin/promo-codes/actions.ts
// Purpose: The server-side logic behind the discount code page: create a code (a
//          percentage, or a fixed amount typed in normal money such as 300 for KES 300)
//          and switch a code on or off.

'use server';

import { field, runApiAction } from '@/lib/action-helpers';

export async function createPromoAction(formData: FormData): Promise<void> {
  const kind = field(formData, 'kind');
  const description = field(formData, 'description');
  const startsOn = field(formData, 'startsOn');
  const maxUses = field(formData, 'maxUses');

  await runApiAction({
    path: '/admin/promo-codes',
    body: {
      code: field(formData, 'code'),
      kind,
      ...(description ? { description } : {}),
      ...(kind === 'percent'
        ? { percent: Number(field(formData, 'percent')) }
        : {
            amountMinor: Math.round(Number(field(formData, 'amount')) * 100),
            currency: field(formData, 'currency'),
          }),
      ...(startsOn ? { startsOn } : {}),
      expiresOn: field(formData, 'expiresOn'),
      ...(maxUses ? { maxUses: Number(maxUses) } : {}),
      perUserLimit: Number(field(formData, 'perUserLimit') || '1'),
      minDays: Number(field(formData, 'minDays') || '1'),
    },
    back: '/admin/promo-codes',
    notice: 'The code was created.',
  });
}

export async function togglePromoAction(formData: FormData): Promise<void> {
  const turnOn = field(formData, 'active') === 'yes';
  await runApiAction({
    path: `/admin/promo-codes/${encodeURIComponent(field(formData, 'id'))}/active`,
    method: 'PATCH',
    body: { active: turnOn },
    back: '/admin/promo-codes',
    notice: turnOn ? 'The code is switched on.' : 'The code is switched off.',
  });
}

// File: frontend/app/admin/promo-codes/actions.ts
// END OF FILE