// Project: Via Nostra
// File: backend/tests/unit/ics.test.ts
// Purpose: Tests the calendar file without a network or database: special characters are
//          escaped, long lines are folded without splitting a character and unfold back
//          to the original, the event spans the right days (ending the day after the
//          last one, also across a month and a year), and the file has the parts every
//          calendar app needs.

import { describe, expect, it } from 'vitest';
import { buildBookingIcs, foldLine, icsEscape } from '../../src/calendar/ics.js';

const NOW = new Date('2026-12-01T09:30:15Z');

describe('icsEscape', () => {
  it('escapes the characters that have a meaning in a calendar file', () => {
    expect(icsEscape('Toyota, Corolla; "x"')).toBe('Toyota\\, Corolla\\; "x"');
    expect(icsEscape('back\\slash')).toBe('back\\\\slash');
    expect(icsEscape('one\nline two\r\nthree')).toBe('one\\nline two\\nthree');
  });
});

describe('foldLine', () => {
  it('leaves a short line alone', () => {
    expect(foldLine('SUMMARY:Short')).toBe('SUMMARY:Short');
  });

  it('folds a long line into lines of at most 75 bytes that unfold to the original', () => {
    const long = `DESCRIPTION:${'abcdefghij '.repeat(30)}`;
    const folded = foldLine(long);
    const lines = folded.split('\r\n');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(long);
  });

  it('never splits a character that takes several bytes', () => {
    const text = `SUMMARY:${'é'.repeat(80)}`;
    const folded = foldLine(text);
    for (const line of folded.split('\r\n')) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(text);
  });
});

describe('buildBookingIcs', () => {
  const base = {
    uid: 'abc@vianostra',
    summary: 'Via Nostra rental: Toyota, Corolla',
    description: 'Line one\nLine two',
    location: 'Westlands Hub, Waiyaki Way, Nairobi',
    now: NOW,
  };

  it('is a complete calendar file with an all-day event and a reminder', () => {
    const ics = buildBookingIcs({ ...base, startDate: '2026-12-24', endDate: '2026-12-27' });
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    for (const line of [
      'VERSION:2.0',
      'UID:abc@vianostra',
      'DTSTAMP:20261201T093015Z',
      'DTSTART;VALUE=DATE:20261224',
      'DTEND;VALUE=DATE:20261228',
      'SUMMARY:Via Nostra rental: Toyota\\, Corolla',
      'LOCATION:Westlands Hub\\, Waiyaki Way\\, Nairobi',
      'DESCRIPTION:Line one\\nLine two',
      'TRIGGER:-P1D',
    ]) {
      expect(ics.split('\r\n'), line).toContain(line);
    }
  });

  it('ends the event the day after the last day, across months and years', () => {
    expect(buildBookingIcs({ ...base, startDate: '2026-12-30', endDate: '2026-12-31' })).toContain('DTEND;VALUE=DATE:20270101');
    expect(buildBookingIcs({ ...base, startDate: '2027-02-27', endDate: '2027-02-28' })).toContain('DTEND;VALUE=DATE:20270301');
    expect(buildBookingIcs({ ...base, startDate: '2028-02-27', endDate: '2028-02-28' })).toContain('DTEND;VALUE=DATE:20280229');
  });

  it('keeps every line within 75 bytes, however long the text', () => {
    const ics = buildBookingIcs({ ...base, description: 'word '.repeat(200), startDate: '2026-12-24', endDate: '2026-12-27' });
    for (const line of ics.split('\r\n')) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
  });
});

// File: backend/tests/unit/ics.test.ts
// END OF FILE