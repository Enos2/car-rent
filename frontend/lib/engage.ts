// Project: Via Nostra
// File: frontend/lib/engage.ts
// Purpose: The shapes of the data for notifications, disputes and ratings of people,
//          and the labels the pages use for them.

import type { OwnerBooking } from './types';

export type NotificationItem = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationListResponse = {
  items: NotificationItem[];
  total: number;
  unreadCount: number;
  limit: number;
  offset: number;
};

export const DISPUTE_CATEGORIES = [
  { value: 'car_damage', label: 'Damage to the car' },
  { value: 'car_condition', label: 'Car not as described or not clean' },
  { value: 'no_show_or_late', label: 'No-show or late arrival' },
  { value: 'extra_charges', label: 'Extra or wrong charges' },
  { value: 'safety', label: 'A safety problem' },
  { value: 'other', label: 'Something else' },
];

export const DISPUTE_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  DISPUTE_CATEGORIES.map((category) => [category.value, category.label]),
);

export const DISPUTE_OUTCOME_LABELS: Record<string, string> = {
  in_favour_of_opener: 'In favour of the person who opened the dispute',
  in_favour_of_other_party: 'In favour of the other person',
  no_fault: 'No fault found',
};

export const DISPUTE_STATUS: Record<string, { label: string; badge: string }> = {
  open: { label: 'Open', badge: 'badge badge-warn' },
  resolved: { label: 'Resolved', badge: 'badge badge-ok' },
  withdrawn: { label: 'Withdrawn', badge: 'badge' },
};

export type EligibleBooking = {
  bookingId: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  status: string;
  myRole: 'renter' | 'owner';
};

export type UserDisputeItem = {
  id: string;
  bookingId: string;
  category: string;
  status: string;
  outcome: string | null;
  createdAt: string;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  messageCount: number;
  myRole: 'renter' | 'owner';
  otherPartyName: string;
};

export type StaffDisputeItem = {
  id: string;
  bookingId: string;
  category: string;
  status: string;
  outcome: string | null;
  createdAt: string;
  carMake: string;
  carModel: string;
  plateNumber: string;
  startDate: string;
  endDate: string;
  messageCount: number;
  renterName: string;
  ownerName: string;
  openedByRole: 'renter' | 'owner';
};

export type DisputeDetail = {
  dispute: {
    id: string;
    bookingId: string;
    category: string;
    description: string;
    status: string;
    outcome: string | null;
    resolution: string | null;
    resolvedAt: string | null;
    createdAt: string;
    openedByRole: 'renter' | 'owner';
    openedByMe: boolean;
  };
  viewerRole: 'renter' | 'owner' | 'staff';
  booking: {
    id: string;
    status: string;
    startDate: string;
    endDate: string;
    carMake: string;
    carModel: string;
    plateNumber: string;
  };
  parties: { renterName?: string; ownerName?: string; otherPartyName?: string };
  messages: Array<{
    id: string;
    authorRole: 'renter' | 'owner' | 'staff';
    body: string;
    createdAt: string;
    mine: boolean;
  }>;
  attachments: Array<{
    id: string;
    uploaderRole: 'renter' | 'owner' | 'staff';
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  }>;
};

export type RatingSummary = { average: number | null; count: number };
export type Reputation = { userId: string; asOwner: RatingSummary; asRenter: RatingSummary };

// An owner's booking row also carries the renter's id.
export type OwnerBookingRow = OwnerBooking & { renterId: string };

// File: frontend/lib/engage.ts
// END OF FILE