// Project: Via Nostra
// File: backend/src/notifications/kinds.ts
// Purpose: The kinds of notification that can also be sent by email: what each is
//          called, whether it is on by default, and whether it is locked on (security
//          alerts cannot be switched off).

export type EmailKindSpec = {
  kind: string;
  label: string;
  description: string;
  locked: boolean;
  defaultOn: boolean;
};

export const EMAIL_KINDS: readonly EmailKindSpec[] = [
  {
    kind: 'booking',
    label: 'Bookings and reminders',
    description: 'New bookings, payments, cancellations, and pick-up and return reminders.',
    locked: false,
    defaultOn: true,
  },
  {
    kind: 'message',
    label: 'Messages',
    description: 'A new message from the renter or the owner of a booking.',
    locked: false,
    defaultOn: false,
  },
  {
    kind: 'verification',
    label: 'Identity verification',
    description: 'When your documents are approved or need changes.',
    locked: false,
    defaultOn: true,
  },
  {
    kind: 'car',
    label: 'My cars',
    description: 'Document reviews, hub inspections and suspensions.',
    locked: false,
    defaultOn: true,
  },
  {
    kind: 'payout',
    label: 'Payouts',
    description: 'When a payout is paid or rejected.',
    locked: false,
    defaultOn: true,
  },
  {
    kind: 'dispute',
    label: 'Disputes',
    description: 'New disputes, replies and decisions.',
    locked: false,
    defaultOn: true,
  },
  {
    kind: 'promotion',
    label: 'Promotions',
    description: 'When our team removes one of your promotions.',
    locked: false,
    defaultOn: true,
  },
  {
    kind: 'review',
    label: 'Reviews',
    description: 'When someone reviews you.',
    locked: false,
    defaultOn: false,
  },
  {
    kind: 'report',
    label: 'Reports',
    description: 'When we have looked at a report you made.',
    locked: false,
    defaultOn: false,
  },
  {
    kind: 'security',
    label: 'Security alerts',
    description: 'Password changes and two-factor login changes. Always sent.',
    locked: true,
    defaultOn: true,
  },
];

export function kindSpec(kind: string): EmailKindSpec | undefined {
  return EMAIL_KINDS.find((spec) => spec.kind === kind);
}

// File: backend/src/notifications/kinds.ts
// END OF FILE