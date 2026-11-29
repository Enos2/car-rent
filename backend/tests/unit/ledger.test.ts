// Project: Via Nostra
// File: backend/tests/unit/ledger.test.ts
// Purpose: Tests the ledger writer without a database, using a pretend connection:
//          a transaction that does not add up to zero is refused before anything is
//          saved, and zero amounts are skipped.

import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import { postLedgerTransaction } from '../../src/payments/ledger.js';

function fakeClient() {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: [{ id: 'tx-1' }], rowCount: 1 };
    },
  } as unknown as pg.PoolClient;
  return { client, calls };
}

describe('postLedgerTransaction', () => {
  it('saves one transaction and one entry per line when the lines add up to zero', async () => {
    const { client, calls } = fakeClient();
    const id = await postLedgerTransaction(client, {
      kind: 'test',
      currency: 'USD',
      lines: [
        { account: 'platform_cash', amountMinor: 1000 },
        { account: 'booking_escrow', amountMinor: -600 },
        { account: 'deposit_held', amountMinor: -400 },
      ],
    });
    expect(id).toBe('tx-1');
    expect(calls).toHaveLength(4);
  });

  it('refuses a transaction that does not add up to zero, and saves nothing', async () => {
    const { client, calls } = fakeClient();
    await expect(
      postLedgerTransaction(client, {
        kind: 'test',
        currency: 'USD',
        lines: [
          { account: 'platform_cash', amountMinor: 1000 },
          { account: 'booking_escrow', amountMinor: -900 },
        ],
      }),
    ).rejects.toThrow(/Unbalanced/);
    expect(calls).toHaveLength(0);
  });

  it('skips zero amounts', async () => {
    const { client, calls } = fakeClient();
    await postLedgerTransaction(client, {
      kind: 'test',
      currency: 'USD',
      lines: [
        { account: 'platform_cash', amountMinor: 500 },
        { account: 'booking_escrow', amountMinor: -500 },
        { account: 'owner_payable', amountMinor: 0 },
      ],
    });
    expect(calls).toHaveLength(3);
  });

  it('does nothing when every amount is zero', async () => {
    const { client, calls } = fakeClient();
    const id = await postLedgerTransaction(client, {
      kind: 'test',
      currency: 'USD',
      lines: [{ account: 'platform_cash', amountMinor: 0 }],
    });
    expect(id).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

// File: backend/tests/unit/ledger.test.ts
// END OF FILE