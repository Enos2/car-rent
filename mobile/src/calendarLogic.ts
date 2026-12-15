// Project: Via Nostra
// File: mobile/src/calendarLogic.ts
// Purpose: The date rules behind the availability calendar, as plain functions: a month laid
//          out in weeks (Monday first), which nights are taken (a booking or an owner's
//          block covers the nights from its start date up to, but not including, its end
//          date, so a rental can end the morning another one starts), which days can start
//          a rental, which can end it (no taken night in between, and within the car's
//          minimum and maximum days), and what happens when a day is tapped. It is the same
//          logic as the website's calendar.

export type DateRange = { startDate: string; endDate: string };

export type CalendarRules = {
  today: string;
  minDays: number;
  maxDays: number;
  ranges: DateRange[];
};

const DAY_MS = 86_400_000;

function toMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

export function addDays(date: string, days: number): string {
  return new Date(toMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

// The number of nights from one date to a later one.
export function dayDiff(from: string, to: string): number {
  return Math.round((toMs(to) - toMs(from)) / DAY_MS);
}

// The first day of the month that a date is in, and of a month some months later.
export function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function addMonths(firstOfMonth: string, count: number): string {
  const moved = new Date(toMs(firstOfMonth));
  moved.setUTCMonth(moved.getUTCMonth() + count);
  return moved.toISOString().slice(0, 10);
}

export function monthTitle(firstOfMonth: string): string {
  return new Date(toMs(firstOfMonth)).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// A month as a flat list of days, Monday first, padded with nulls to whole weeks.
export function monthGrid(firstOfMonth: string): Array<string | null> {
  const first = new Date(toMs(firstOfMonth));
  const offset = (first.getUTCDay() + 6) % 7;
  const total = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: Array<string | null> = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= total; day += 1) {
    cells.push(addDays(firstOfMonth, day - 1));
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  return cells;
}

// A night is taken when a booking or a block covers it: from its start date up to, but not
// including, its end date.
export function isNightTaken(date: string, ranges: DateRange[]): boolean {
  return ranges.some((range) => range.startDate <= date && date < range.endDate);
}

// The earliest taken night on or after a date, or null when there is none.
export function firstTakenNight(from: string, ranges: DateRange[]): string | null {
  let found: string | null = null;
  for (const range of ranges) {
    if (range.endDate <= from) {
      continue;
    }
    const candidate = range.startDate > from ? range.startDate : from;
    if (found === null || candidate < found) {
      found = candidate;
    }
  }
  return found;
}

// A rental can start on a day that is today or later and whose night is free.
export function canStart(day: string, rules: CalendarRules): boolean {
  return day >= rules.today && !isNightTaken(day, rules.ranges);
}

// A rental starting on `start` can end on `day` when that makes a rental of an allowed length
// and no night in between is taken (the return day itself may be a taken day: the car comes
// back the morning the next rental starts).
export function canEnd(day: string, start: string, rules: CalendarRules): boolean {
  if (day <= start) {
    return false;
  }
  const nights = dayDiff(start, day);
  if (nights < rules.minDays || nights > rules.maxDays) {
    return false;
  }
  const blocked = firstTakenNight(start, rules.ranges);
  return blocked === null || day <= blocked;
}

export type Picked = { start: string; end: string; hint: string };

// What the selection becomes when a day is tapped. The first tap sets the pick-up day, the
// second the return day; a tap after that starts again. A day that cannot be chosen leaves the
// selection alone and says why.
export function pickDay(current: { start: string; end: string }, day: string, rules: CalendarRules): Picked {
  const keep = (hint: string): Picked => ({ start: current.start, end: current.end, hint });
  const startFresh = (): Picked =>
    canStart(day, rules) ? { start: day, end: '', hint: '' } : keep('That day is not available.');

  if (!current.start || current.end || day <= current.start) {
    return startFresh();
  }
  if (canEnd(day, current.start, rules)) {
    return { start: current.start, end: day, hint: '' };
  }
  const nights = dayDiff(current.start, day);
  if (nights < rules.minDays) {
    return keep(`This car must be rented for at least ${rules.minDays} ${rules.minDays === 1 ? 'day' : 'days'}.`);
  }
  if (nights > rules.maxDays) {
    return keep(`This car can be rented for at most ${rules.maxDays} days.`);
  }
  return keep('The car is booked in between. Choose an earlier return day.');
}

// Whether a day can be tapped right now.
export function isPickable(day: string, current: { start: string; end: string }, rules: CalendarRules): boolean {
  if (canStart(day, rules)) {
    return true;
  }
  return Boolean(current.start) && !current.end && canEnd(day, current.start, rules);
}

// File: mobile/src/calendarLogic.ts
// END OF FILE