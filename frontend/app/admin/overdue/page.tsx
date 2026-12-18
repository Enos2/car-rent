// Project: Via Nostra
// File: frontend/app/admin/overdue/page.tsx
// Purpose: The staff list of overdue returns: every rental whose car should be back already,
//          the longest overdue first, with the renter's contact, how many days late it is and
//          the late fee that has built up (the most that can be kept from the deposit). A
//          link opens the booking, where the return is recorded and the late fee is set.

import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';
import { requireStaff } from '@/lib/session';

type Overdue = {
  id: string;
  carMake: string;
  carModel: string;
  plate: string;
  hubName: string;
  hubCity: string;
  renterName: string;
  renterEmail: string;
  endDate: string;
  currency: string;
  lateDays: number;
  feePerDayMinor: number;
  maxChargeMinor: number;
};

export default async function OverduePage() {
  const { token } = await requireStaff('bookings.read');
  const result = await apiRequest<{ today: string; items: Overdue[] }>('/admin/overdue', { token });
  if (!result.ok) {
    return <div className="alert">{result.error.message}</div>;
  }

  return (
    <div className="stack">
      <h2>Overdue returns</h2>
      <p className="hint">
        Cars that should be back already. When you record the return, the late fee shown here is filled in for you. You can
        reduce or waive it, with a reason, but never raise it.
      </p>
      {result.data.items.length === 0 ? (
        <div className="empty">
          <p>Nothing is overdue. Every car that should be back is back.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Car</th>
                <th>Hub</th>
                <th>Renter</th>
                <th>Was due</th>
                <th className="num">Days late</th>
                <th className="num">Late fee so far</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    {item.carMake} {item.carModel}
                    <p className="hint">{item.plate}</p>
                  </td>
                  <td>
                    {item.hubName}
                    <p className="hint">{item.hubCity}</p>
                  </td>
                  <td>
                    {item.renterName}
                    <p className="hint">{item.renterEmail}</p>
                  </td>
                  <td>{formatDate(item.endDate)}</td>
                  <td className="num">{item.lateDays}</td>
                  <td className="num">
                    {formatMoney(item.maxChargeMinor, item.currency)}
                    <p className="hint">{formatMoney(item.feePerDayMinor, item.currency)} a day</p>
                  </td>
                  <td className="num">
                    <Link href={`/admin/bookings/${item.id}`} className="btn btn-ghost btn-small">
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// File: frontend/app/admin/overdue/page.tsx
// END OF FILE