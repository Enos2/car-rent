// Project: Via Nostra
// File: frontend/lib/search.ts
// Purpose: The shapes of the data for searching cars by dates: the price for the whole
//          period on each car, and the period that was searched.

import type { CarListing } from './types';

export type SearchPricing = {
  days: number;
  subtotalMinor: number;
  depositMinor: number;
  totalMinor: number;
};

export type SearchedCar = CarListing & { pricing?: SearchPricing };

export type SearchPeriod = { startDate: string; endDate: string; days: number };

export type CarSearchPage = {
  items: SearchedCar[];
  total: number;
  limit: number;
  offset: number;
  period: SearchPeriod | null;
};

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// File: frontend/lib/search.ts
// END OF FILE