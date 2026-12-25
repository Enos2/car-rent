// Project: Via Nostra
// File: frontend/app/not-found.tsx
// Purpose: Shown when a page, car or booking does not exist.

import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className="container page">
      <h1>We could not find that page</h1>
      <p className="section-intro">The link may be old, or the car may no longer be listed.</p>
      <div className="actions">
        <Link href="/cars" className="btn">
          Browse cars
        </Link>
        <Link href="/help" className="btn btn-ghost">
          Get help
        </Link>
      </div>
    </div>
  );
}

// File: frontend/app/not-found.tsx
// END OF FILE