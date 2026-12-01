// Project: Via Nostra
// File: frontend/lib/feed.ts
// Purpose: The shapes of the data for the home feed and promotions, and the labels
//          the pages use for them.

export type FeedItem = {
  promotionId: string;
  headline: string;
  body: string | null;
  createdAt: string;
  expiresAt: string;
  car: {
    id: string;
    make: string;
    model: string;
    year: number;
    seats: number;
    transmission: 'manual' | 'automatic';
    fuelType: 'petrol' | 'diesel' | 'hybrid' | 'electric';
    currency: string;
    dailyPriceMinor: number;
    coverPhotoId: string | null;
  };
  hub: { id: string; name: string; city: string; countryCode: string };
  owner: { displayName: string; accountType: 'individual' | 'company' };
  rating: { average: number | null; count: number };
};

export type FeedResponse = {
  items: FeedItem[];
  total: number;
  limit: number;
  offset: number;
};

export type PromotionEffectiveStatus = 'active' | 'expired' | 'removed' | 'hidden';

export type OwnerPromotion = {
  id: string;
  carId: string;
  headline: string;
  body: string | null;
  status: 'active' | 'removed' | 'hidden';
  effectiveStatus: PromotionEffectiveStatus;
  hiddenReason: string | null;
  expiresAt: string;
  createdAt: string;
  carMake: string;
  carModel: string;
  plateNumber: string;
  carStatus: string;
};

export type AdminPromotion = OwnerPromotion & { ownerName: string; ownerEmail: string };

export const PROMOTION_LABELS: Record<PromotionEffectiveStatus, { label: string; badge: string }> = {
  active: { label: 'Showing in the feed', badge: 'badge badge-ok' },
  expired: { label: 'Ended', badge: 'badge' },
  removed: { label: 'Removed', badge: 'badge' },
  hidden: { label: 'Removed by our team', badge: 'badge badge-bad' },
};

// File: frontend/lib/feed.ts
// END OF FILE