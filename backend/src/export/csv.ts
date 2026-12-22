// Project: Via Nostra
// File: backend/src/export/csv.ts
// Purpose: Builds a CSV file that spreadsheets open correctly: a cell is quoted when it holds a
//          comma, a quote or a line break, text that starts with a character a spreadsheet would
//          run as a formula (= + - @) is made harmless, whole numbers are written without
//          decimals and others with two, lines end with CRLF, and the file starts with the marker
//          that makes Excel read accents and other letters correctly.

export type CsvValue = string | number | null | undefined;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  let text = value;
  // A spreadsheet runs text that starts with one of these as a formula: a single quote stops that.
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows: CsvValue[][]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// File: backend/src/export/csv.ts
// END OF FILE