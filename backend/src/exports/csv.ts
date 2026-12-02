// Project: Via Nostra
// File: backend/src/exports/csv.ts
// Purpose: Turns rows of data into a CSV file that spreadsheets can open. Text that
//          starts with a character a spreadsheet would run as a formula (= + - @) gets
//          a leading apostrophe, so a malicious name or note can never run code on the
//          accountant's computer. Numbers, including negative ones, are left alone.

export type CsvCell = string | number | boolean | Date | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) {
    return '';
  }
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string' && FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

// The file starts with a byte-order mark so Excel reads accents and symbols correctly.
export function toCsv(headers: readonly string[], rows: readonly CsvCell[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

// File: backend/src/exports/csv.ts
// END OF FILE