// Project: Via Nostra
// File: frontend/components/AutoRefresh.tsx
// Purpose: Refreshes the page every few seconds, for a limited time, so a person waiting
//          for their payment to be confirmed sees the result without pressing anything.

'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function AutoRefresh({
  everySeconds = 5,
  forMinutes = 20,
}: {
  everySeconds?: number;
  forMinutes?: number;
}) {
  const router = useRouter();

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > forMinutes * 60_000) {
        clearInterval(timer);
        return;
      }
      router.refresh();
    }, everySeconds * 1000);
    return () => clearInterval(timer);
  }, [router, everySeconds, forMinutes]);

  return null;
}

// File: frontend/components/AutoRefresh.tsx
// END OF FILE