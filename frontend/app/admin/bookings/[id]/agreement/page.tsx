// Project: Via Nostra
// File: frontend/app/admin/bookings/[id]/agreement/page.tsx
// Purpose: A rental agreement for one booking, filled in from the booking, for staff to
//          print and have signed at hand-over. Printing hides the menus. DRAFT WORDING:
//          have a lawyer review it before real customers sign it.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { apiRequest } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { requireStaff } from '@/lib/session';
import type { AdminBooking } from '@/lib/types';

export const metadata: Metadata = { title: 'Rental agreement' };

const PRINT_STYLE = `@media print {
  header, footer, .subnav, .section-head, .no-print { display: none !important; }
}`;

const CONDITIONS = [
  'Only the renter named here may drive the car, with a valid driving licence.',
  'The renter keeps to the traffic laws and pays fines, tolls and parking charges from the rental.',
  'The car is returned to the same hub, on time, in the condition received and with the same fuel level.',
  'Any accident, damage, theft or breakdown is reported to the hub at once, and to the police where required.',
  'Damage found at return may be taken from the deposit, with a written reason.',
  'The Via Nostra Terms and Conditions and Rental Rules also apply.',
];

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { token } = await requireStaff('bookings.read');
  const result = await apiRequest<{ booking: AdminBooking }>(`/admin/bookings/${encodeURIComponent(id)}`, { token });
  if (!result.ok) {
    if (result.status === 404 || result.status === 400) {
      notFound();
    }
    return <div className="alert">{result.error.message}</div>;
  }
  const { booking } = result.data;
  const money = (amount: number): string => formatMoney(amount, booking.currency);

  const details: Array<[string, string]> = [
    ['Booking', booking.id],
    ['Renter', `${booking.renterName} (${booking.renterEmail})`],
    ['Owner', booking.ownerName],
    ['Car', `${booking.carMake} ${booking.carModel}, plate ${booking.plateNumber}`],
    ['Hub', `${booking.hubName}, ${booking.hubCity}`],
    ['Dates', `${formatDate(booking.startDate)} to ${formatDate(booking.endDate)} (${booking.days} ${booking.days === 1 ? 'day' : 'days'})`],
    ['Rental price', money(booking.subtotalMinor)],
    ['Refundable deposit', money(booking.depositMinor)],
  ];

  return (
    <div className="form-panel">
      <style>{PRINT_STYLE}</style>
      <p className="hint no-print">Print with your browser (Ctrl+P, or Cmd+P on a Mac).</p>
      <h2>Via Nostra rental agreement</h2>
      <dl className="kv">
        {details.map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <h3>Conditions</h3>
      <ol>
        {CONDITIONS.map((condition) => (
          <li key={condition}>{condition}</li>
        ))}
      </ol>

      <h3>At hand-over</h3>
      <p>Renter&rsquo;s ID number: ______________________</p>
      <p>Driving licence number: ______________________</p>
      <p>Odometer (km): ____________ Fuel level (%): ____________</p>
      <p>Existing damage: ________________________________________</p>

      <h3>Signatures</h3>
      <p style={{ marginTop: 32 }}>Renter: ______________________ Date: ____________</p>
      <p style={{ marginTop: 32 }}>Hub staff: ______________________ Date: ____________</p>
    </div>
  );
}

// File: frontend/app/admin/bookings/[id]/agreement/page.tsx
// END OF FILE