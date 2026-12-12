// Project: Via Nostra
// File: frontend/app/admin/promo-codes/page.tsx
// Purpose: The discount codes page for finance staff: every code with what it gives, its
//          dates, how often it was used, whether it is on, a button to switch it, and a
//          form to create a new one. Via Nostra pays for discounts out of its commission,
//          so owners always earn what they would have, and a percentage cannot be larger
//          than the smallest commission rate.

import type { Metadata } from 'next';
import { createPromoAction, togglePromoAction } from '@/app/admin/promo-codes/actions';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Discount codes' };

type PromoRow = {
  id: string;
  code: string;
  description: string | null;
  kind: 'percent' | 'fixed';
  percentBps: number | null;
  amountMinor: number | null;
  currency: string | null;
  startsAt: string;
  expiresAt: string;
  maxUses: number | null;
  perUserLimit: number;
  minDays: number;
  active: boolean;
  used: number;
  givenMinor: number;
};

function stateOf(row: PromoRow): { label: string; badge: string } {
  const now = Date.now();
  if (!row.active) {
    return { label: 'Switched off', badge: 'badge' };
  }
  if (new Date(row.expiresAt).getTime() <= now) {
    return { label: 'Expired', badge: 'badge badge-bad' };
  }
  if (new Date(row.startsAt).getTime() > now) {
    return { label: 'Not started', badge: 'badge badge-warn' };
  }
  if (row.maxUses !== null && row.used >= row.maxUses) {
    return { label: 'Used up', badge: 'badge badge-warn' };
  }
  return { label: 'Active', badge: 'badge badge-ok' };
}

export default async function PromoCodesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireStaff('finance.read');
  const query = await searchParams;
  const canManage = user.permissions.includes('finance.manage');
  const result = await apiRequest<{ items: PromoRow[] }>('/admin/promo-codes?limit=100', { token });

  return (
    <div className="stack">
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <div className="callout">
        <strong>How discounts work:</strong> a code lowers what the renter pays. Via Nostra pays for the
        discount out of its own commission, so owners always earn exactly what they would have. A code can
        never take the whole commission, amounts are rounded down to whole shillings (M-Pesa takes no
        cents), and a percentage can be at most the smallest commission rate (15% by default).
      </div>

      {canManage ? (
        <form action={createPromoAction} className="form-panel">
          <h2>New code</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="code">Code</label>
              <input id="code" name="code" type="text" pattern="[A-Za-z0-9]{4,20}" minLength={4} maxLength={20} placeholder="WELCOME15" required />
              <p className="hint">4 to 20 letters or numbers. Renters can type it in any letter case.</p>
            </div>
            <div className="field">
              <label htmlFor="kind">Type</label>
              <select id="kind" name="kind" defaultValue="percent">
                <option value="percent">A percentage off the rental</option>
                <option value="fixed">A fixed amount off</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="percent">Percentage (for a percentage code)</label>
              <input id="percent" name="percent" type="number" step="0.5" min="0.5" max="15" defaultValue="10" />
            </div>
            <div className="field">
              <label htmlFor="amount">Amount (for a fixed code)</label>
              <input id="amount" name="amount" type="number" step="1" min="1" placeholder="300" />
            </div>
            <div className="field">
              <label htmlFor="currency">Currency (for a fixed code)</label>
              <input id="currency" name="currency" type="text" defaultValue="KES" minLength={3} maxLength={3} />
            </div>
            <div className="field">
              <label htmlFor="expiresOn">Last day it works</label>
              <input id="expiresOn" name="expiresOn" type="date" required />
            </div>
            <div className="field">
              <label htmlFor="startsOn">First day it works (optional)</label>
              <input id="startsOn" name="startsOn" type="date" />
            </div>
            <div className="field">
              <label htmlFor="maxUses">Total uses allowed (optional)</label>
              <input id="maxUses" name="maxUses" type="number" min="1" />
            </div>
            <div className="field">
              <label htmlFor="perUserLimit">Uses per person</label>
              <input id="perUserLimit" name="perUserLimit" type="number" min="1" defaultValue="1" />
            </div>
            <div className="field">
              <label htmlFor="minDays">Shortest rental (days)</label>
              <input id="minDays" name="minDays" type="number" min="1" defaultValue="1" />
            </div>
            <div className="field wide">
              <label htmlFor="description">Note for yourself (optional)</label>
              <input id="description" name="description" type="text" maxLength={200} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary">
            Create the code
          </button>
        </form>
      ) : null}

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No discount codes yet.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Code</th>
                <th>Gives</th>
                <th>Works</th>
                <th>Rules</th>
                <th className="num">Used</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((row) => {
                const state = stateOf(row);
                return (
                  <tr key={row.id}>
                    <td>
                      <strong className="mono">{row.code}</strong>
                      {row.description ? <p className="hint">{row.description}</p> : null}
                    </td>
                    <td>
                      {row.kind === 'percent' && row.percentBps !== null
                        ? `${row.percentBps / 100}% off`
                        : `${formatMoney(row.amountMinor ?? 0, row.currency ?? 'KES')} off`}
                    </td>
                    <td>
                      {formatDate(row.startsAt)} to {formatDate(new Date(new Date(row.expiresAt).getTime() - 1).toISOString())}
                    </td>
                    <td className="hint">
                      {row.perUserLimit} per person
                      {row.minDays > 1 ? `, ${row.minDays}+ days` : ''}
                    </td>
                    <td className="num">
                      {row.used}
                      {row.maxUses !== null ? ` of ${row.maxUses}` : ''}
                    </td>
                    <td>
                      <span className={state.badge}>{state.label}</span>
                    </td>
                    <td>
                      {canManage ? (
                        <form action={togglePromoAction}>
                          <input type="hidden" name="id" value={row.id} />
                          <input type="hidden" name="active" value={row.active ? 'no' : 'yes'} />
                          <button type="submit" className="btn btn-ghost btn-small">
                            {row.active ? 'Switch off' : 'Switch on'}
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// File: frontend/app/admin/promo-codes/page.tsx
// END OF FILE