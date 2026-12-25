// Project: Via Nostra
// File: frontend/app/manifest.ts
// Purpose: Lets people add the website to their phone's home screen like an app.

import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Via Nostra',
    short_name: 'Via Nostra',
    description: 'Rent and share cars you can trust.',
    start_url: '/',
    display: 'standalone',
    background_color: '#f6f8fb',
    theme_color: '#0e7c86',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}

// File: frontend/app/manifest.ts
// END OF FILE