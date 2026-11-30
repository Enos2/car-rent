// Project: Via Nostra
// File: backend/tests/unit/search-schema.test.ts
// Purpose: Tests the rules for searching cars by dates without a database: both dates
//          or none, the end after the start, and a proper date format.

import { describe, expect, it } from 'vitest';
import { searchSchema } from '../../src/cars/schemas.js';

describe('searchSchema', () => {
  it('accepts a search with no dates and fills in the defaults', () => {
    const result = searchSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.limit).toBe(20);
      expect(result.data.sort).toBe('newest');
    }
  });

  it('accepts a pick-up date with a later return date', () => {
    expect(searchSchema.safeParse({ startDate: '2026-12-01', endDate: '2026-12-04' }).success).toBe(true);
  });

  it('needs both dates or neither', () => {
    expect(searchSchema.safeParse({ startDate: '2026-12-01' }).success).toBe(false);
    expect(searchSchema.safeParse({ endDate: '2026-12-04' }).success).toBe(false);
  });

  it('needs the return date to be after the pick-up date', () => {
    expect(searchSchema.safeParse({ startDate: '2026-12-04', endDate: '2026-12-04' }).success).toBe(false);
    expect(searchSchema.safeParse({ startDate: '2026-12-04', endDate: '2026-12-01' }).success).toBe(false);
  });

  it('rejects dates in the wrong format', () => {
    expect(searchSchema.safeParse({ startDate: '12/01/2026', endDate: '12/04/2026' }).success).toBe(false);
    expect(searchSchema.safeParse({ startDate: 'tomorrow', endDate: 'friday' }).success).toBe(false);
  });
});

// File: backend/tests/unit/search-schema.test.ts
// END OF FILE