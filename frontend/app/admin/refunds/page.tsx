// Project: Via Nostra
// File: frontend/app/admin/refunds/page.tsx
// Purpose: The finance page for M-Pesa refunds to send by hand: each refund with the
//          renter's name and phone number and the amount. Finance staff send the money
//          from the M-Pesa app, type the M-Pesa code and press "I sent it", which tells
//          the renter and records it in the audit log.

import type { Metadata } from 'next';
import { markRefundSentAction } from '@/app/admin/refunds/actions';
import Flash from '@/components/Flash';
import Pager from '@/components/Pager';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDateTime, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { PAGE_SIZE, offsetFor, pageFrom } from '@/lib/paging';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Refunds to send' };

type RefundDue = {
  id: string;
  bookingId: string;
  renterName: string;
  phone: string | null;
  car: string;
  amountMinor: number;
  currency: string;
  createdAt: string;
};

export default async function RefundsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireStaff('finance.read');
  const query = await searchParams;
  const page = pageFrom(firstParam(query.page));
  const canSend = user.permissions.includes('finance.manage');

  const result = await apiRequest<{ items: RefundDue[]; total: number }>(
    `/admin/refunds-due?limit=${PAGE_SIZE}&offset=${offsetFor(page)}`,
    { token },
  );

  return (
    <div className="stack">
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <div className="callout">
        <strong>How to send a refund:</strong> open the M-Pesa app, choose <em>Send Money</em>, send the
        amount to the number below, then type the M-Pesa code you get (for example QGH7ABC123) and press
        <em> I sent it</em>. Check the number and the amount twice: M-Pesa payments cannot be undone.
      </div>

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No refunds are waiting to be sent.</p>
        </div>
      ) : (
        <div className="stack">
          {result.data.items.map((refund) => (
            <div className="form-panel" key={refund.id}>
              <div className="section-head">
                <h3 style={{ margin: 0 }}>{formatMoney(refund.amountMinor, refund.currency)}</h3>
                <span className="hint">{formatDateTime(refund.createdAt)}</span>
              </div>
              <p>
                <strong>{refund.renterName}</strong> &middot; {refund.car}
              </p>
              <p>
                Send to:{' '}
                {refund.phone ? (
                  <a href={`tel:${refund.phone.replace(/\s+/g, '')}`}>
                    <strong>{refund.phone}</strong>
                  </a>
                ) : (
                  <span className="field-error">
                    We have no phone number for this payment. Contact the renter before sending.
                  </span>
                )}
              </p>

              {canSend ? (
                <form action={markRefundSentAction} className="inline-form">
                  <input type="hidden" name="id" value={refund.id} />
                  <input
                    type="text"
                    name="mpesaCode"
                    placeholder="M-Pesa code, for example QGH7ABC123"
                    pattern="[A-Za-z0-9]{8,14}"
                    minLength={8}
                    maxLength={14}
                    required
                  />
                  <button type="submit" className="btn btn-ok btn-small">
                    I sent it
                  </button>
                </form>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {result.ok ? (
        <Pager
          basePath="/admin/refunds"
          params={{}}
          page={page}
          pageSize={PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/refunds/page.tsx
// END OF FILE