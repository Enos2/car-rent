// Project: Via Nostra
// File: frontend/app/error.tsx
// Purpose: Shown when a page fails unexpectedly, with a button to try again.

'use client';

import Link from 'next/link';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="container page">
      <h1>Something went wrong</h1>
      <p className="section-intro">
        Please try again. If you were paying or booking, check your bookings before repeating it.
      </p>
      <div className="actions">
        <button type="button" className="btn" onClick={reset}>
          Try again
        </button>
        <Link href="/help" className="btn btn-ghost">
          Get help
        </Link>
      </div>
    </div>
  );
}

// File: frontend/app/error.tsx
// END OF FILE