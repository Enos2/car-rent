// Project: Via Nostra
// File: frontend/lib/staff-ops.ts
// Purpose: The shapes of the data for the staff analytics page, the hub today board and
//          the two-factor reset requests.

export type AnalyticsMoney = {
  currency: string;
  bookedMinor: number;
  bookings: number;
  commissionMinor: number;
  refundedMinor: number;
  paidOutMinor: number;
};

export type AnalyticsResponse = {
  days: number;
  bookings: { created: number; paid: number; completed: number; cancelled: number; expired: number };
  byDay: Array<{ day: string; count: number }>;
  users: { newUsers: number; total: number; verified: number };
  carsByStatus: Array<{ status: string; count: number }>;
  topHubs: Array<{ id: string; name: string; city: string; bookings: number }>;
  money?: AnalyticsMoney[];
};

export type TodayBooking = {
  id: string;
  status: string;
  car: string;
  plateNumber: string;
  renterName: string;
  renterPhone: string | null;
  startDate: string;
  endDate: string;
};

export type WaitingCar = {
  id: string;
  car: string;
  plateNumber: string;
  ownerName: string;
  approvedAt: string | null;
};

export type HubBoard = {
  id: string;
  name: string;
  city: string;
  pickups: { late: TodayBooking[]; today: TodayBooking[]; tomorrow: TodayBooking[] };
  returns: { overdue: TodayBooking[]; today: TodayBooking[]; tomorrow: TodayBooking[] };
  inspections: WaitingCar[];
};

export type TodayResponse = { today: string; hubs: HubBoard[] };

export type MfaResetItem = {
  id: string;
  userId: string;
  email: string;
  fullName: string;
  roles: string[];
  note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
};

// File: frontend/lib/staff-ops.ts
// END OF FILE