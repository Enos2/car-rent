// Project: Via Nostra
// File: frontend/components/AvailabilityCalendar.tsx
// Purpose: A calendar on a car's page that shows two months at a time with the days that are
//          already booked or blocked greyed out, and lets the renter tap the pick-up day and
//          then the return day. The days between are highlighted. It follows the booking
//          rules (a rental can end the morning another begins, the length must suit the car)
//          and says why when a tapped day cannot be used. The dates are handed back to the
//          booking form, which still accepts typed dates.

'use client';

import { useState } from 'react';
import {
  addMonths,
  isNightTaken,
  isPickable,
  monthGrid,
  monthStart,
  monthTitle,
  pickDay,
} from '@/lib/calendar';
import type { CalendarRules, DateRange } from '@/lib/calendar';

type Props = {
  ranges: DateRange[];
  today: string;
  start: string;
  end: string;
  minDays: number;
  maxDays: number;
  onChange: (start: string, end: string) => void;
};

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS_AHEAD = 11;

export default function AvailabilityCalendar(props: Props) {
  const [offset, setOffset] = useState(0);
  const [hint, setHint] = useState('');

  const rules: CalendarRules = {
    today: props.today,
    minDays: props.minDays,
    maxDays: props.maxDays,
    ranges: props.ranges,
  };
  const current = { start: props.start, end: props.end };
  const thisMonth = monthStart(props.today);
  const shown = [addMonths(thisMonth, offset), addMonths(thisMonth, offset + 1)];

  function tap(day: string) {
    const result = pickDay(current, day, rules);
    setHint(result.hint);
    if (result.start !== props.start || result.end !== props.end) {
      props.onChange(result.start, result.end);
    }
  }

  return (
    <div className="field" aria-label="Availability calendar">
      <label>Pick your dates</label>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <button type="button" className="btn btn-ghost btn-small" disabled={offset <= 0} onClick={() => setOffset(offset - 1)}>
          &lsaquo; Earlier
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          disabled={offset >= MONTHS_AHEAD - 1}
          onClick={() => setOffset(offset + 1)}
        >
          Later &rsaquo;
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {shown.map((firstOfMonth) => (
          <div key={firstOfMonth} style={{ flex: '1 1 220px', minWidth: 220 }}>
            <div style={{ fontWeight: 700, textAlign: 'center', marginBottom: 4 }}>{monthTitle(firstOfMonth)}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
              {WEEKDAYS.map((name) => (
                <div key={name} className="hint" style={{ textAlign: 'center', fontSize: '0.7rem' }}>
                  {name}
                </div>
              ))}
              {monthGrid(firstOfMonth).map((day, index) => {
                if (!day) {
                  return <div key={`blank-${index}`} />;
                }
                const taken = isNightTaken(day, props.ranges);
                const past = day < props.today;
                const pickable = isPickable(day, current, rules);
                const isStart = day === props.start;
                const isEnd = day === props.end;
                const inside = Boolean(props.start && props.end && day > props.start && day < props.end);
                const state = isStart ? 'pick-up day' : isEnd ? 'return day' : inside ? 'in your rental' : taken ? 'booked' : past ? 'past' : 'free';
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={!pickable}
                    onClick={() => tap(day)}
                    aria-label={`${day}, ${state}`}
                    aria-pressed={isStart || isEnd}
                    style={{
                      height: 34,
                      border: pickable && !isStart && !isEnd ? '1px solid var(--border, #d9e0ea)' : '1px solid transparent',
                      borderStyle: taken && pickable ? 'dashed' : 'solid',
                      borderRadius: 6,
                      cursor: pickable ? 'pointer' : 'not-allowed',
                      fontSize: '0.85rem',
                      background: isStart || isEnd ? '#1f6feb' : inside ? '#dbe8ff' : taken ? '#eceff3' : 'transparent',
                      color: isStart || isEnd ? '#ffffff' : taken ? '#8d98a8' : past ? '#c3cad4' : 'inherit',
                      textDecoration: taken && !pickable ? 'line-through' : 'none',
                    }}
                  >
                    {Number(day.slice(8))}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <p className="hint" style={{ marginTop: 6 }}>
        Grey days are booked. Tap your pick-up day, then your return day. A car can come back the morning another
        rental starts.
      </p>
      {hint ? <p className="field-error">{hint}</p> : null}
    </div>
  );
}

// File: frontend/components/AvailabilityCalendar.tsx
// END OF FILE