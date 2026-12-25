// Project: Via Nostra
// File: frontend/app/help/actions.ts
// Purpose: Sends the Help page's contact form to the backend.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { describeError, field, withMessage } from '@/lib/action-helpers';

export async function sendSupportMessageAction(formData: FormData): Promise<void> {
  const result = await apiRequest('/support', {
    method: 'POST',
    body: {
      name: field(formData, 'name'),
      email: field(formData, 'email'),
      subject: field(formData, 'subject'),
      message: field(formData, 'message'),
    },
  });
  if (!result.ok) {
    redirect(withMessage('/help', 'error', describeError(result.error)));
  }
  redirect(withMessage('/help', 'notice', 'Your message was sent. We will answer by email.'));
}

// File: frontend/app/help/actions.ts
// END OF FILE