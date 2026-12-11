// Project: Via Nostra
// File: backend/src/push/service.ts
// Purpose: Turns a notification into a push message on the person's phones. Only the
//          kinds that matter are pushed (reviews and reports are not), and only links
//          inside the app are passed on.

import { sendPushMessages } from './expo.js';
import { deletePushTokens, listPushTokens } from './repository.js';

const PUSH_KINDS = new Set([
  'booking',
  'message',
  'verification',
  'car',
  'payout',
  'dispute',
  'promotion',
  'security',
]);

export async function pushNotification(input: {
  userId: string;
  kind: string;
  title: string;
  body: string;
  link?: string | null;
}): Promise<void> {
  if (!PUSH_KINDS.has(input.kind)) {
    return;
  }
  const tokens = await listPushTokens(input.userId);
  if (tokens.length === 0) {
    return;
  }
  const link =
    input.link && input.link.startsWith('/') && !input.link.startsWith('//') ? input.link : null;
  const dead = await sendPushMessages(
    tokens.map((to) => ({
      to,
      title: input.title.replace(/[\r\n]+/g, ' ').slice(0, 100),
      body: input.body.slice(0, 200),
      data: { link },
    })),
  );
  await deletePushTokens(dead);
}

// File: backend/src/push/service.ts
// END OF FILE