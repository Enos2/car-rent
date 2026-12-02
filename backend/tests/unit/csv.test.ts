// Project: Via Nostra
// File: backend/tests/unit/csv.test.ts
// Purpose: Tests the CSV writer without a database: quoting of commas, quotes and line
//          breaks, spreadsheet formulas being defused, negative numbers staying numbers,
//          empty cells and dates, and the shape of a whole file.

import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../../src/exports/csv.js';

describe('csvCell', () => {
  it('leaves plain text, numbers and true or false alone', () => {
    expect(csvCell('hello')).toBe('hello');
    expect(csvCell(12345)).toBe('12345');
    expect(csvCell(true)).toBe('true');
  });

  it('puts text with commas, quotes or line breaks inside quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
  });

  it('defuses text a spreadsheet would run as a formula', () => {
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(csvCell('+1 555 0100')).toBe("'+1 555 0100");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@sum')).toBe("'@sum");
    expect(csvCell('\tcmd')).toBe("'\tcmd");
  });

  it('keeps negative numbers as numbers, because amounts can be negative', () => {
    expect(csvCell(-5000)).toBe('-5000');
    expect(csvCell(0)).toBe('0');
  });

  it('writes nothing for empty values and a standard form for dates', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(new Date('2026-01-02T03:04:05Z'))).toBe('2026-01-02T03:04:05.000Z');
  });
});

describe('toCsv', () => {
  it('writes a byte-order mark, a header row and one line per row, ending in a new line', () => {
    expect(toCsv(['a', 'b'], [[1, 'x'], [2, '=y']])).toBe("\uFEFFa,b\r\n1,x\r\n2,'=y\r\n");
  });

  it('writes only the header when there are no rows', () => {
    expect(toCsv(['a', 'b'], [])).toBe('\uFEFFa,b\r\n');
  });
});

// File: backend/tests/unit/csv.test.ts
// END OF FILE