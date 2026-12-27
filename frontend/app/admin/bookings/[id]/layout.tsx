// Project: Via Nostra
// File: frontend/app/admin/bookings/[id]/layout.tsx
// Purpose: Adds a link to the printable rental agreement to every staff page of a booking.

import Link from 'next/link';
import type { ReactNode } from 'react';

export default async function BookingLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      <p className="hint no-print">
        <Link href={`/admin/bookings/${encodeURIComponent(id)}/agreement`}>Rental agreement (to print)</Link>
      </p>
      {children}
    </>
  );
}

// File: frontend/app/admin/bookings/[id]/layout.tsx
// END OF FILE