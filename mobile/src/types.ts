// Project: Via Nostra
// File: mobile/src/types.ts
// Purpose: The shapes of the data the app receives from the API: cars, a car's details,
//          bookings, and the state of a payment.

export type CarListing = {
  id: string;
  make: string;
  model: string;
  year: number;
  color: string | null;
  seats: number;
  transmission: string;
  fuelType: string;
  description: string | null;
  currency: string;
  dailyPriceMinor: number;
  depositMinor: number;
  minRentalDays: number;
  maxRentalDays: number;
  coverPhotoId: string | null;
  hub: { id: string; name: string; city: string };
  owner: { displayName: string; accountType: string };
  pricing?: { days: number; subtotalMinor: number; depositMinor: number; totalMinor: number };
};

export type CarSearch = {
  items: CarListing[];
  total: number;
  period: { startDate: string; endDate: string; days: number } | null;
};

export type CarDetail = { car: CarListing; photos: Array<{ id: string }> };

export type BookingStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'handed_over'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'expired';

export type BookingItem = {
  id: string;
  status: BookingStatus;
  carMake: string;
  carModel: string;
  startDate: string;
  endDate: string;
  days: number;
  currency: string;
  subtotalMinor: number;
  depositMinor: number;
  expiresAt: string | null;
  refundMinor: number | null;
};

export type PaymentAttempt = {
  reference: string | null;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded_late' | 'needs_review';
  failureReason: string | null;
  testMode: boolean;
};

export type BookingDetail = {
  booking: BookingItem;
  hub: { name: string; city: string; address: string; openingHours: string | null; contactPhone: string | null } | null;
  paymentAttempt: PaymentAttempt | null;
};

// File: mobile/src/types.ts
// END OF FILE