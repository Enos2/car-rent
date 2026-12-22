// Project: Via Nostra
// File: backend/tests/unit/csv.test.ts
// Purpose: Tests the CSV builder without a database: plain cells are left alone, cells with commas,
//          quotes or line breaks are quoted (quotes doubled), text that a spreadsheet would run as a
//          formula is made harmless, numbers and empty cells are written right, and the file has
//          the Excel marker and CRLF line ends.

import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from '../../src/export/csv.js';

describe('csvCell', () => {
  it('leaves plain text alone', () => {
    expect(csvCell('Toyota Corolla')).toBe('Toyota Corolla');
    expect(csvCell('KDA 123A')).toBe('KDA 123A');
  });

  it('quotes cells with commas, quotes and line breaks, doubling the quotes', () => {
    expect(csvCell('Corolla, 2019')).toBe('"Corolla, 2019"');
    expect(csvCell('The "big" one')).toBe('"The ""big"" one"');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
  });

  it('makes text that a spreadsheet would run as a formula harmless', () => {
    expect(csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(csvCell('+254700000000')).toBe("'+254700000000");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
  });

  it('writes numbers and empty cells right', () => {
    expect(csvCell(40)).toBe('40');
    expect(csvCell(80.5)).toBe('80.50');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(-12.3)).toBe('-12.30');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });
});

describe('toCsv', () => {
  it('starts with the Excel marker and ends every line with CRLF', () => {
    const text = toCsv([
      ['a', 'b'],
      [1, 'x,y'],
    ]);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1)).toBe('a,b\r\n1,"x,y"\r\n');
  });

  it('gives only the marker and a line end for no rows', () => {
    expect(toCsv([])).toBe('\uFEFF\r\n');
  });
});

// File: backend/tests/unit/csv.test.ts
// END OF FILE