// Project: Via Nostra
// File: mobile/src/disputeLabels.ts
// Purpose: What the categories, statuses and outcomes of a dispute are called in the app,
//          so every dispute screen describes them the same way.

import type { Tone } from './carStatus';

export const CATEGORIES: Array<{ value: string; label: string }> = [
  { value: 'car_damage', label: 'Car damage' },
  { value: 'car_condition', label: 'Car condition' },
  { value: 'no_show_or_late', label: 'No-show or late' },
  { value: 'extra_charges', label: 'Extra charges' },
  { value: 'safety', label: 'Safety' },
  { value: 'other', label: 'Other' },
];

export function categoryLabel(value: string): string {
  return CATEGORIES.find((category) => category.value === value)?.label ?? value;
}

export function disputeStatus(status: string): { text: string; tone: Tone } {
  switch (status) {
    case 'open':
      return { text: 'Open', tone: 'warn' };
    case 'resolved':
      return { text: 'Resolved', tone: 'ok' };
    case 'withdrawn':
      return { text: 'Withdrawn', tone: 'neutral' };
    default:
      return { text: status, tone: 'neutral' };
  }
}

export function outcomeText(outcome: string | null, openedByMe: boolean): string {
  switch (outcome) {
    case 'in_favour_of_opener':
      return openedByMe ? 'Decided in your favour' : 'Decided in favour of the person who opened it';
    case 'in_favour_of_other_party':
      return openedByMe ? 'Decided in favour of the other person' : 'Decided in your favour';
    case 'no_fault':
      return 'Decided: nobody at fault';
    default:
      return '';
  }
}

// File: mobile/src/disputeLabels.ts
// END OF FILE