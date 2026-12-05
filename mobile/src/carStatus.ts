// Project: Via Nostra
// File: mobile/src/carStatus.ts
// Purpose: What each status of a car is called in the app, and which colour its badge
//          has, so every screen describes a car the same way.

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad';

export const CAR_STATUS: Record<string, { text: string; tone: Tone }> = {
  draft: { text: 'Draft', tone: 'neutral' },
  submitted: { text: 'Being reviewed', tone: 'warn' },
  rejected: { text: 'Needs changes', tone: 'bad' },
  awaiting_dropoff: { text: 'Bring it to the hub', tone: 'warn' },
  live: { text: 'Live', tone: 'ok' },
  paused: { text: 'Paused', tone: 'neutral' },
  suspended: { text: 'Suspended', tone: 'bad' },
  retired: { text: 'Removed', tone: 'neutral' },
};

export function carStatusLabel(status: string): { text: string; tone: Tone } {
  return CAR_STATUS[status] ?? { text: status, tone: 'neutral' };
}

// File: mobile/src/carStatus.ts
// END OF FILE