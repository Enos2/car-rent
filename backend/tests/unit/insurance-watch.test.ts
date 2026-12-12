// Project: Via Nostra
// File: backend/tests/unit/insurance-watch.test.ts
// Purpose: Tests which insurance warning applies with a given number of days left,
//          without a database: nothing more than 30 days ahead, the right warning in
//          between, one on the last day, and none once the insurance has ended.

import { describe, expect, it } from 'vitest';
import { warningThreshold } from '../../src/insurance/watch.js';

describe('warningThreshold', () => {
  it('gives no warning more than 30 days ahead, or once the insurance has ended', () => {
    for (const days of [31, 60, 365]) {
      expect(warningThreshold(days), String(days)).toBeNull();
    }
    for (const days of [0, -1, -30]) {
      expect(warningThreshold(days), String(days)).toBeNull();
    }
  });

  it('gives the smallest warning that still applies', () => {
    expect(warningThreshold(30)).toBe(30);
    expect(warningThreshold(29)).toBe(30);
    expect(warningThreshold(15)).toBe(30);
    expect(warningThreshold(14)).toBe(14);
    expect(warningThreshold(8)).toBe(14);
    expect(warningThreshold(7)).toBe(7);
    expect(warningThreshold(4)).toBe(7);
    expect(warningThreshold(3)).toBe(3);
    expect(warningThreshold(2)).toBe(3);
    expect(warningThreshold(1)).toBe(1);
  });

  it('ignores numbers that are not whole days', () => {
    expect(warningThreshold(2.5)).toBeNull();
    expect(warningThreshold(Number.NaN)).toBeNull();
  });
});

// File: backend/tests/unit/insurance-watch.test.ts
// END OF FILE