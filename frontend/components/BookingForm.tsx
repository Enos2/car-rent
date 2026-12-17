// Project: Via Nostra
// File: frontend/components/BookingForm.tsx
// Purpose: The booking box on a car's page: a calendar that shows which days are free and
//          lets the renter tap the pick-up and return days (the dates can still be typed,
//          and are already filled in when the renter came from a search by dates), a
//          discount code, the price (weekdays and weekend days priced by their own dates,
//          the car's long-rental discount, and the refundable deposit) and the button that
//          creates the booking. The discount code is worked out when the booking is created
//          and shown on the booking and its receipt.

'use client';

import { useActionState, useState } from 'react';
import { createBookingAction } from '@/app/booking-actions';
import AvailabilityCalendar from '@/components/AvailabilityCalendar';
import { daysBetween, formatMoney } from '@/lib/format';
import { rentalPrice } from '@/lib/pricing';
import type { DateRange } from '@/lib/calendar';

type Props = {
  carId: string;
  currency: string;
  dailyPriceMinor: number;
  depositMinor: number;
  minDays: number;
  maxDays: number;
  today: string;
  blocked: DateRange[];
  weeklyPercent: number;
  monthlyPercent: number;
  weekendPercent: number;
  initialStart?: string;
  initialEnd?: string;
};

export default function BookingForm(props: Props) {
  const [state, formAction, pending] = useActionState(createBookingAction, undefined);
  const [start, setStart] = useState(state?.values?.startDate ?? props.initialStart ?? '');
  const [end, setEnd] = useState(state?.values?.endDate ?? props.initialEnd ?? '');
  const [promo, setPromo] = useState(state?.values?.promoCode ?? '');

  const days = start && end ? daysBetween(start, end) : 0;
  const validDays = days >= props.minDays && days <= props.maxDays;
  const price = rentalPrice(
    props.dailyPriceMinor,
    Math.max(days, 0),
    { weeklyPercent: props.weeklyPercent, monthlyPercent: props.monthlyPercent },
    start || undefined,
    props.weekendPercent,
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="carId" value={props.carId} />

      {state?.message ? <div className="alert">{state.message}</div> : null}

      <AvailabilityCalendar
        ranges={props.blocked}
        today={props.today}
        start={start}
        end={end}
        minDays={props.minDays}
        maxDays={props.maxDays}
        onChange={(nextStart, nextEnd) => {
          setStart(nextStart);
          setEnd(nextEnd);
        }}
      />

      <div className="field">
        <label htmlFor="startDate">Pick-up date</label>
        <input
          id="startDate"
          name="startDate"
          type="date"
          min={props.today}
          value={start}
          onChange={(event) => setStart(event.target.value)}
          required
        />
      </div>

      <div className="field">
        <label htmlFor="endDate">Return date</label>
        <input
          id="endDate"
          name="endDate"
          type="date"
          min={start || props.today}
          value={end}
          onChange={(event) => setEnd(event.target.value)}
          required
        />
        <p className="hint">
          Rent for {props.minDays} to {props.maxDays} days.
        </p>
      </div>

      <div className="field">
        <label htmlFor="promoCode">Discount code (optional)</label>
        <input
          id="promoCode"
          name="promoCode"
          type="text"
          value={promo}
          onChange={(event) => setPromo(event.target.value.toUpperCase())}
          maxLength={30}
          autoComplete="off"
          autoCapitalize="characters"
        />
        <p className="hint">The discount is worked out when you book, and shown on your booking and receipt.</p>
      </div>

      {days >= 1 ? (
        <div className="estimate">
          {price.weekendDays > 0 ? (
            <>
              {price.weekdays > 0 ? (
                <div>
                  <span>
                    {formatMoney(props.dailyPriceMinor, props.currency)} x {price.weekdays} {price.weekdays === 1 ? 'weekday' : 'weekdays'}
                  </span>
                  <span>{formatMoney(props.dailyPriceMinor * price.weekdays, props.currency)}</span>
                </div>
              ) : null}
              <div>
                <span>
                  {formatMoney(price.weekendDailyMinor, props.currency)} x {price.weekendDays} weekend{' '}
                  {price.weekendDays === 1 ? 'day' : 'days'}
                </span>
                <span>{formatMoney(price.weekendDailyMinor * price.weekendDays, props.currency)}</span>
              </div>
            </>
          ) : (
            <div>
              <span>
                {formatMoney(props.dailyPriceMinor, props.currency)} x {days} {days === 1 ? 'day' : 'days'}
              </span>
              <span>{formatMoney(price.grossMinor, props.currency)}</span>
            </div>
          )}
          {price.discountMinor > 0 ? (
            <div>
              <span>Long-rental discount ({price.percent}%)</span>
              <span>-{formatMoney(price.discountMinor, props.currency)}</span>
            </div>
          ) : null}
          <div>
            <span>Refundable deposit</span>
            <span>{formatMoney(props.depositMinor, props.currency)}</span>
          </div>
          <div>
            <strong>Total to pay{promo ? ' (before your discount code)' : ''}</strong>
            <strong>{formatMoney(price.subtotalMinor + props.depositMinor, props.currency)}</strong>
          </div>
          {!validDays ? (
            <p className="field-error">
              This car can be rented for {props.minDays} to {props.maxDays} days.
            </p>
          ) : null}
        </div>
      ) : null}

      <button type="submit" className="btn btn-primary" disabled={pending || !validDays}>
        {pending ? 'Booking...' : 'Book this car'}
      </button>
      <p className="hint">You pay on the next page. The car is held for you while you pay.</p>
    </form>
  );
}

// File: frontend/components/BookingForm.tsx
// END OF FILE