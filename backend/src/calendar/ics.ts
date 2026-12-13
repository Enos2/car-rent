// Project: Via Nostra
// File: backend/src/calendar/ics.ts
// Purpose: Builds a calendar file (.ics) for a booking that any calendar app can read: an
//          all-day event from the pick-up date to the return date with the hub's address,
//          what to bring, and a reminder the day before. Text is escaped and long lines are
//          folded the way the calendar standard (RFC 5545) requires.

// Commas, semicolons, backslashes and new lines have a special meaning in a calendar file.
export function icsEscape(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

// Lines may be at most 75 bytes; a longer line continues on the next line after a space.
// A character is never split in the middle.
export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const character of line) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > limit) {
      parts.push(current);
      current = ' ';
      bytes = 1;
      limit = 75;
    }
    current += character;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n');
}

// 2026-12-24 becomes 20261224.
function compactDate(date: string): string {
  return date.replace(/-/g, '');
}

// The day after a date (an all-day event ends the day after its last day).
function nextDay(date: string): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + 1);
  return moved.toISOString().slice(0, 10);
}

function stamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function buildBookingIcs(input: {
  uid: string;
  summary: string;
  description: string;
  location: string;
  startDate: string;
  endDate: string;
  now: Date;
}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Via Nostra//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${input.uid}`,
    `DTSTAMP:${stamp(input.now)}`,
    `DTSTART;VALUE=DATE:${compactDate(input.startDate)}`,
    `DTEND;VALUE=DATE:${compactDate(nextDay(input.endDate))}`,
    `SUMMARY:${icsEscape(input.summary)}`,
    `LOCATION:${icsEscape(input.location)}`,
    `DESCRIPTION:${icsEscape(input.description)}`,
    'TRANSP:OPAQUE',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Your rental starts tomorrow',
    'TRIGGER:-P1D',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

// File: backend/src/calendar/ics.ts
// END OF FILE