// Project: Via Nostra
// File: frontend/app/notifications/actions.ts
// Purpose: The server-side logic behind the notification buttons: opening a
//          notification marks it as read and takes the person to the page it is
//          about, and "mark all as read" clears the count.

'use server';

import { redirect } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { field } from '@/lib/action-helpers';
import { getToken } from '@/lib/session';

// Only plain pages of this website are allowed as the place to go next.
function safeLink(value: string): string {
  return /^\/[A-Za-z0-9/_?=&%.-]*$/.test(value) && !value.startsWith('//') ? value : '/notifications';
}

export async function openNotificationAction(formData: FormData): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  const id = field(formData, 'id');
  await apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', token });
  redirect(safeLink(field(formData, 'link')));
}

export async function markAllReadAction(): Promise<void> {
  const token = await getToken();
  if (!token) {
    redirect('/login');
  }
  await apiRequest('/notifications/read-all', { method: 'POST', token });
  redirect('/notifications');
}

// File: frontend/app/notifications/actions.ts
// END OF FILE