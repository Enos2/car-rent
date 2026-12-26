// Project: Via Nostra
// File: frontend/app/sitemap.ts
// Purpose: The sitemap that search engines read at /sitemap.xml: the main public pages, every car
//          that can be rented now and every owner who has one, each with when it last changed.
//          The list comes from the API. If the API cannot be reached, the main pages are still
//          listed, so the sitemap never fails. The address of the site comes from SITE_URL.

import type { MetadataRoute } from 'next';
import { apiRequest } from '@/lib/api';

const BASE = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

type SitemapData = {
  cars: Array<{ id: string; updatedAt: string }>;
  owners: Array<{ id: string; updatedAt: string }>;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const pages: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${BASE}/cars`, lastModified: now, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${BASE}/hubs`, lastModified: now, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${BASE}/rent`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${BASE}/how-it-works`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${BASE}/earn`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${BASE}/safety`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${BASE}/help`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${BASE}/legal/rules`, lastModified: now, changeFrequency: 'monthly', priority: 0.3 },
  ];

  const result = await apiRequest<SitemapData>('/sitemap');
  if (!result.ok) {
    return pages;
  }

  const hubs = await apiRequest<{ items: Array<{ city: string }> }>('/hubs/directory');
  if (hubs.ok) {
    for (const city of new Set(hubs.data.items.map((hub) => hub.city))) {
      pages.push({
        url: `${BASE}/rent/${encodeURIComponent(city)}`,
        lastModified: now,
        changeFrequency: 'daily',
        priority: 0.7,
      });
    }
  }

  for (const car of result.data.cars) {
    pages.push({
      url: `${BASE}/cars/${car.id}`,
      lastModified: new Date(car.updatedAt),
      changeFrequency: 'daily',
      priority: 0.8,
    });
  }
  for (const owner of result.data.owners) {
    pages.push({
      url: `${BASE}/owners/${owner.id}`,
      lastModified: new Date(owner.updatedAt),
      changeFrequency: 'weekly',
      priority: 0.5,
    });
  }
  return pages;
}

// File: frontend/app/sitemap.ts
// END OF FILE