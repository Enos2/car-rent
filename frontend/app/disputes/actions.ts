// Project: Via Nostra
// File: frontend/app/disputes/actions.ts
// Purpose: The server-side logic behind the dispute pages for renters, owners and
//          support staff: open a dispute, send a message, upload photo evidence and
//          withdraw a dispute.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { describeError, field, runApiAction, withMessage } from '@/lib/action-helpers';
import { getToken } from '@/lib/session';

function enc(value: string): string {
  return encodeURIComponent(value);
}

// Only plain site paths are allowed as the place to return to.
function safeBack(value: string, fallback: string): string {
  return /^\/[A-Za-z0-9/_-]*$/.test(value) ? value : fallback;
}

export async function openDisputeAction(formData: FormData): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const bookingId = field(formData, 'bookingId');
  const result = await apiRequest<{ dispute: { id: string } }>('/disputes', {
    method: 'POST',
    token,
    body: {
      bookingId,
      category: field(formData, 'category'),
      description: field(formData, 'description'),
    },
  });
  if (!result.ok) {
    if (result.status === 401) {
      redirect('/login');
    }
    redirect(withMessage(`/disputes/new?booking=${enc(bookingId)}`, 'error', describeError(result.error)));
  }
  redirect(
    withMessage(
      `/disputes/${result.data.dispute.id}`,
      'notice',
      'Your dispute was opened. The other person and our team can now reply.',
    ),
  );
}

export async function postDisputeMessageAction(formData: FormData): Promise<void> {
  const id = field(formData, 'disputeId');
  await runApiAction({
    path: `/disputes/${enc(id)}/messages`,
    body: { body: field(formData, 'body') },
    back: safeBack(field(formData, 'back'), `/disputes/${id}`),
    notice: 'Message sent.',
  });
}

export async function uploadDisputeEvidenceAction(formData: FormData): Promise<void> {
  const id = field(formData, 'disputeId');
  const back = safeBack(field(formData, 'back'), `/disputes/${id}`);
  const files = formData
    .getAll('files')
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);
  if (files.length === 0) {
    redirect(withMessage(back, 'error', 'Please choose at least one photo.'));
  }
  if (files.length > 5) {
    redirect(withMessage(back, 'error', 'Upload at most 5 photos at a time.'));
  }

  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  let uploaded = 0;
  for (const file of files) {
    const body = new FormData();
    body.append('file', file, file.name);
    const result = await apiRequest(`/disputes/${enc(id)}/attachments`, {
      method: 'POST',
      formData: body,
      token,
    });
    if (!result.ok) {
      if (result.status === 401) {
        redirect('/login');
      }
      const reason = describeError(result.error);
      redirect(
        withMessage(back, 'error', uploaded > 0 ? `${uploaded} uploaded, then: ${reason}` : reason),
      );
    }
    uploaded += 1;
  }
  redirect(withMessage(back, 'notice', `${uploaded} photo${uploaded === 1 ? '' : 's'} uploaded.`));
}

export async function withdrawDisputeAction(formData: FormData): Promise<void> {
  const id = field(formData, 'disputeId');
  await runApiAction({
    path: `/disputes/${enc(id)}/withdraw`,
    back: safeBack(field(formData, 'back'), `/disputes/${id}`),
    notice: 'The dispute was withdrawn.',
  });
}

// File: frontend/app/disputes/actions.ts
// END OF FILE