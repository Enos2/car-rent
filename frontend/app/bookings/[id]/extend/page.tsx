// Project: Via Nostra
// File: frontend/app/bookings/[id]/extend/page.tsx
// Purpose: Extending a rental, in two steps: the renter picks a new return date and sees the
//          exact price of the extra days (and why a date cannot be used, if it cannot), then
//          confirms and pays (with an M-Pesa phone number when the site uses M-Pesa). When the
//          rental is already overdue it says so, with what a late day costs, and explains that
//          extending costs the normal daily price for those days instead of a late fee. The
//          page also lists the earlier extensions and, while a payment is waiting for the
//          phone prompt, refreshes by itself. Only the renter, and only while they have the car.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { extendRentalAction } from '@/app/extension-actions';
import { simulateProviderAction } from '@/app/payment-actions';
import AutoRefresh from '@/components/AutoRefresh';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { firstParam, formatDate, formatMoney, todayIso } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import type { BookingPageData } from '@/lib/payments';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Extend your rental' };

type Quote =
  | { ok: true; oldEndDate: string; newEndDate: string; extraDays: number; amountMinor: number; currency: string; newTotalDays: number }
  | { ok: false; message: string };

type Extension = {
  id: string;
  oldEndDate: string;
  newEndDate: string;
  extraDays: number;
  amountMinor: number;
  currency: string;
  status: 'pending_payment' | 'paid' | 'cancelled';
  cancelReason: string | null;
  reference?: string | null;
  testMode?: boolean;
};

type LateInfo = { lateDays: number; feePerDayMinor: number; accruedMinor: number; maxChargeMinor: number; currency: string };

const STATUS_TEXT: Record<Extension['status'], { label: string; badge: string }> = {
  pending_payment: { label: 'Waiting for payment', badge: 'badge badge-warn' },
  paid: { label: 'Extended', badge: 'badge badge-ok' },
  cancelled: { label: 'Not extended', badge: 'badge badge-bad' },
};

function dayAfter(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

export default async function ExtendPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const { token, user } = await requireUser();
  const encoded = encodeURIComponent(id);

  const [booking, list, lateResult] = await Promise.all([
    apiRequest<BookingPageData>(`/bookings/${encoded}`, { token }),
    apiRequest<{ items: Extension[] }>(`/bookings/${encoded}/extensions`, { token }),
    apiRequest<LateInfo>(`/bookings/${encoded}/late-fee`, { token }),
  ]);
  if (!booking.ok || !list.ok || booking.data.booking.renterId !== user.id) {
    notFound();
  }

  const info = booking.data.booking;
  const late = lateResult.ok && lateResult.data.lateDays > 0 ? lateResult.data : null;
  const askPhone = booking.data.payment?.provider === 'mpesa';
  const waiting = list.data.items.find((item) => item.status === 'pending_payment');
  const canExtend = info.status === 'in_progress';

  const newEnd = firstParam(query.newEnd);
  const quote =
    canExtend && !waiting && /^\d{4}-\d{2}-\d{2}$/.test(newEnd)
      ? await apiRequest<Quote>(`/bookings/${encoded}/extension-quote`, { method: 'POST', token, body: { newEndDate: newEnd } })
      : null;
  // The earliest return date that can be chosen: after the current one, and after today.
  const earliest = [dayAfter(info.endDate), dayAfter(todayIso())].sort().at(-1) ?? dayAfter(info.endDate);

  return (
    <div className="container page" style={{ maxWidth: 680 }}>
      {waiting ? <AutoRefresh everySeconds={5} forMinutes={20} /> : null}
      <p className="hint">
        <Link href={`/bookings/${id}`}>&larr; Back to the booking</Link>
      </p>
      <h1>
        Extend your rental: {info.carMake} {info.carModel}
      </h1>
      <p className="hint">
        You return the car on <strong>{formatDate(info.endDate)}</strong>. You can keep it longer if nobody else has it
        booked. You pay only for the extra days, at the same daily price, and there is no extra deposit.
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      {late ? (
        <div className="alert">
          <strong>
            Your rental is {late.lateDays} {late.lateDays === 1 ? 'day' : 'days'} overdue.
          </strong>{' '}
          A late day costs {formatMoney(late.feePerDayMinor, late.currency)}, {formatMoney(late.accruedMinor, late.currency)}{' '}
          so far, and it is kept from your deposit when the car comes back. Return the car to the hub, or extend your rental
          below: you then pay the normal daily price for these days instead of the late fee.
        </div>
      ) : null}

      {waiting ? (
        <div className="callout">
          <strong>Waiting for your payment to be confirmed</strong> for {waiting.extraDays}{' '}
          {waiting.extraDays === 1 ? 'extra day' : 'extra days'} until {formatDate(waiting.newEndDate)} (
          {formatMoney(waiting.amountMinor, waiting.currency)}).{' '}
          {askPhone ? 'Check your phone and enter your M-Pesa PIN. ' : ''}This page updates by itself. Please do not pay
          again.
          {waiting.testMode && waiting.reference ? (
            <div className="actions" style={{ marginTop: 8 }}>
              <form action={simulateProviderAction}>
                <input type="hidden" name="reference" value={waiting.reference} />
                <input type="hidden" name="bookingId" value={id} />
                <input type="hidden" name="result" value="succeed" />
                <button type="submit" className="btn btn-ok btn-small">
                  Test: provider confirms
                </button>
              </form>
            </div>
          ) : null}
        </div>
      ) : null}

      {!canExtend ? (
        <div className="callout">
          You can extend a rental while you have the car, after you confirmed that you received it.
        </div>
      ) : !waiting ? (
        <form method="get" className="form-panel">
          <div className="field">
            <label htmlFor="newEnd">New return date</label>
            <input id="newEnd" name="newEnd" type="date" min={earliest} defaultValue={newEnd || earliest} required />
          </div>
          <button type="submit" className="btn btn-ghost">
            See the price
          </button>
        </form>
      ) : null}

      {quote && quote.ok && quote.data.ok ? (
        <form action={extendRentalAction} className="form-panel">
          <h2>
            {quote.data.extraDays} extra {quote.data.extraDays === 1 ? 'day' : 'days'}:{' '}
            {formatMoney(quote.data.amountMinor, quote.data.currency)}
          </h2>
          <p className="hint">
            You return the car on {formatDate(quote.data.newEndDate)} instead of {formatDate(quote.data.oldEndDate)}. That
            makes {quote.data.newTotalDays} days in total.
          </p>
          <input type="hidden" name="bookingId" value={id} />
          <input type="hidden" name="newEnd" value={quote.data.newEndDate} />
          {askPhone ? (
            <div className="field">
              <label htmlFor="phone">M-Pesa phone number</label>
              <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0712 345 678" maxLength={20} required />
              <p className="hint">You will get a prompt on this phone. Enter your M-Pesa PIN to approve it.</p>
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary">
            {askPhone ? 'Extend and pay with M-Pesa' : 'Extend and pay'} {formatMoney(quote.data.amountMinor, quote.data.currency)}
          </button>
        </form>
      ) : null}
      {quote && quote.ok && !quote.data.ok ? <div className="alert">{quote.data.message}</div> : null}
      {quote && !quote.ok ? <div className="alert">{quote.error.message}</div> : null}

      {list.data.items.length > 0 ? (
        <>
          <h2>Your extensions</h2>
          <div className="row-list">
            {list.data.items.map((item) => (
              <div className="row-card" key={item.id}>
                <div>
                  <strong>
                    {item.extraDays} {item.extraDays === 1 ? 'day' : 'days'}, until {formatDate(item.newEndDate)}
                  </strong>
                  <p>{formatMoney(item.amountMinor, item.currency)}</p>
                  {item.status === 'cancelled' && item.cancelReason ? <p className="hint">{item.cancelReason}</p> : null}
                </div>
                <span className={STATUS_TEXT[item.status].badge}>{STATUS_TEXT[item.status].label}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

// File: frontend/app/bookings/[id]/extend/page.tsx
// END OF FILE