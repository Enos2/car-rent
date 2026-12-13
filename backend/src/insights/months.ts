// Project: Via Nostra
// File: backend/src/insights/months.ts
// Purpose: Lists the last few months, oldest first, as YYYY-MM in Nairobi time (UTC+3), for
//          the owner's earnings chart.

export function lastMonths(count: number, nowMs: number = Date.now()): string[] {
  const nairobi = new Date(nowMs + 3 * 3_600_000);
  let year = nairobi.getUTCFullYear();
  let month = nairobi.getUTCMonth() + 1;
  const months: string[] = [];
  for (let index = 0; index < count; index += 1) {
    months.unshift(`${year}-${String(month).padStart(2, '0')}`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
}

// File: backend/src/insights/months.ts
// END OF FILE