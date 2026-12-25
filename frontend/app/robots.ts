// Project: Via Nostra
// File: frontend/app/robots.ts
// Purpose: The rules that search engines read at /robots.txt: they may visit the public pages
//          (the cars, the owners, the hubs, the rules) and are kept out of the pages that belong to
//          one person or to staff (the staff console, bookings, the account, payouts, alerts, the
//          login and sign-up pages), and are pointed to the sitemap. The address of the site comes
//          from SITE_URL.

import type { MetadataRoute } from 'next';

const BASE = (process.env.SITE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/admin',
          '/account',
          '/bookings',
          '/owner/',
          '/owner$',
          '/favourites',
          '/alerts',
          '/notifications',
          '/disputes',
          '/verify',
          '/files',
          '/login',
          '/register',
          '/reset-password',
        ],
      },
    ],
    sitemap: `${BASE}/sitemap.xml`,
  };
}

// File: frontend/app/robots.ts
// END OF FILE