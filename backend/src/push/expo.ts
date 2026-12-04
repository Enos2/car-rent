// Project: Via Nostra
// File: backend/src/push/expo.ts
// Purpose: Sends push messages to phones through Expo's free push service. With
//          PUSH_DRIVER=console (the default) a message is printed in the terminal
//          instead of being sent. While tests run, messages are kept in memory and
//          nothing is ever sent, whatever the settings say. Addresses that Expo says no
//          longer exist are handed back so they can be deleted.

import { config } from '../config.js';

export type PushMessage = {
  to: string;
  title: string;
  body: string;
  data: { link: string | null };
};

export type PushTicket = { status?: string; details?: { error?: string } };

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';
const CHUNK_SIZE = 100;
const outbox: PushMessage[] = [];

export function getPushOutbox(): readonly PushMessage[] {
  return outbox;
}

export function clearPushOutbox(): void {
  outbox.length = 0;
}

// Expo answers with one ticket per message, in the same order. A ticket that says the
// device is not registered means the address is dead and must be removed.
export function tokensToRemove(
  messages: readonly PushMessage[],
  tickets: readonly PushTicket[],
): string[] {
  const dead: string[] = [];
  tickets.forEach((ticket, index) => {
    const message = messages[index];
    if (message && ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
      dead.push(message.to);
    }
  });
  return dead;
}

// Returns the addresses that should be deleted. Never throws: a failed push must not
// break the action that caused it.
export async function sendPushMessages(messages: readonly PushMessage[]): Promise<string[]> {
  if (messages.length === 0) {
    return [];
  }

  if (config.nodeEnv === 'test') {
    outbox.push(...messages);
    while (outbox.length > 100) {
      outbox.shift();
    }
    return [];
  }

  if ((process.env.PUSH_DRIVER ?? 'console') !== 'expo') {
    for (const message of messages) {
      console.log(
        `\n--- Push (printed, not sent: PUSH_DRIVER=console) ---\nTo: ${message.to}\n${message.title}\n${message.body}\nLink: ${message.data.link ?? '(none)'}\n---\n`,
      );
    }
    return [];
  }

  const accessToken = process.env.EXPO_ACCESS_TOKEN ?? '';
  const dead: string[] = [];
  for (let start = 0; start < messages.length; start += CHUNK_SIZE) {
    const chunk = messages.slice(start, start + CHUNK_SIZE);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(EXPO_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(chunk),
        signal: controller.signal,
      });
      if (!response.ok) {
        console.error(`The push service answered ${response.status}`);
        continue;
      }
      const json = (await response.json()) as { data?: PushTicket[] };
      dead.push(...tokensToRemove(chunk, json.data ?? []));
    } catch (error) {
      console.error('Could not send push messages:', error instanceof Error ? error.message : error);
    } finally {
      clearTimeout(timer);
    }
  }
  return dead;
}

// File: backend/src/push/expo.ts
// END OF FILE