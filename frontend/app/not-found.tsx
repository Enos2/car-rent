// Project: Via Nostra
// File: frontend/app/not-found.tsx
// Purpose: Shown when a page, car or booking does not exist.

import type { Metadata } from 'next';
import Link from 'next/link';
import './info.css';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <>
      <section className="banner">
        <div className="container">
          <p className="plate-big" style={{ color: 'var(--navy)' }}>
            404
          </p>
          <h1>Wrong turn</h1>
          <p>We could not find that page. The link may be old, or the car may no longer be listed.</p>
        </div>
      </section>
      <div className="container page">
        <div className="actions">
          <Link href="/cars" className="btn btn-primary">
            Browse cars
          </Link>
          <Link href="/help" className="btn btn-ghost">
            Get help
          </Link>
        </div>
      </div>
    </>
  );
}

// File: frontend/app/not-found.tsx
// END OF FILE