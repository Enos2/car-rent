// Project: Via Nostra
// File: backend/tests/integration/payout-codes.test.ts
// Purpose: Tests paying owners by hand with M-Pesa through the real API and a real test
//          database: finance staff must type the M-Pesa code of the money they sent, a
//          wrong-looking code is refused, the code is saved on the payout (in capitals),
//          and the books balance afterwards.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../src/db.js';
import {
  api,
  createUser,
  ledgerBalances,
  ledgerTotal,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

// These must be set before the application is loaded.
vi.hoisted(() => {
  process.env.PAYMENT_PROVIDER = 'mpesa';
  process.env.MPESA_ENV = 'sandbox';
  process.env.MPESA_CONSUMER_KEY = 'test-key';
  process.env.MPESA_CONSUMER_SECRET = 'test-secret';
  process.env.MPESA_SHORTCODE = '174379';
  process.env.MPESA_PASSKEY = 'test-passkey';
  process.env.MPESA_CALLBACK_BASE_URL = 'https://example.test';
  process.env.MPESA_CALLBACK_SECRET = 'callback-secret-for-tests-123456';
});

describe.skipIf(!testDatabaseConfigured)('payouts paid by hand with M-Pesa', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // Earnings for the owner (and cash for the platform) as a balanced pair of ledger entries.
  async function giveBalance(userId: string, amountMinor: number): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const transaction = await client.query<{ id: string }>(
        `INSERT INTO ledger_transactions (kind, currency) VALUES ('test', 'USD') RETURNING id`,
      );
      const id = transaction.rows[0]?.id;
      await client.query(
        `INSERT INTO ledger_entries (transaction_id, account, currency, amount_minor, user_id)
         VALUES ($1, 'owner_payable', 'USD', $2, $3), ($1, 'platform_cash', 'USD', $4, NULL)`,
        [id, -amountMinor, userId, amountMinor],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async function requested() {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    await giveBalance(owner.id, 5000);
    const financeToken = tokenFor(app, (await createUser({ roles: ['finance_admin'] })).id);
    const created = await api(app, {
      method: 'POST',
      url: '/payouts',
      token: tokenFor(app, owner.id),
      body: { amountMinor: 5000, currency: 'USD', destination: 'M-Pesa 0712345678' },
    });
    expect(created.status).toBe(201);
    return { payoutId: created.body.payout.id as string, financeToken };
  }

  const pay = (token: string, payoutId: string, body?: unknown) =>
    api(app, { method: 'POST', url: `/admin/payouts/${payoutId}/pay`, token, ...(body !== undefined ? { body } : {}) });

  async function payoutState(id: string) {
    const result = await pool.query<{ status: string; provider_reference: string | null }>(
      `SELECT status::text AS status, provider_reference FROM payouts WHERE id = $1`,
      [id],
    );
    return result.rows[0];
  }

  it('does not mark a payout paid without the M-Pesa code', async () => {
    const s = await requested();
    const result = await pay(s.financeToken, s.payoutId);
    expect(result.status).toBe(400);
    expect(result.body.message).toContain('M-Pesa code');
    expect((await payoutState(s.payoutId))?.status).toBe('requested');
  });

  it('refuses a code that cannot be an M-Pesa code', async () => {
    const s = await requested();
    for (const mpesaCode of ['x', 'too short', '<script>alert(1)</script>', 'A'.repeat(20)]) {
      expect((await pay(s.financeToken, s.payoutId, { mpesaCode })).status).toBe(400);
    }
    expect((await payoutState(s.payoutId))?.status).toBe('requested');
  });

  it('saves the code in capitals on the payout, and keeps the books balanced', async () => {
    const s = await requested();
    const paid = await pay(s.financeToken, s.payoutId, { mpesaCode: 'qgh7payout1' });
    expect(paid.status).toBe(200);
    expect(paid.body.payout.providerReference).toBe('QGH7PAYOUT1');
    expect(await payoutState(s.payoutId)).toEqual({ status: 'paid', provider_reference: 'QGH7PAYOUT1' });

    const balances = await ledgerBalances();
    expect(balances.platform_cash).toBe(0);
    expect(balances.owner_payable).toBe(0);
    expect(balances.payout_pending).toBe(0);
    expect(await ledgerTotal()).toBe(0);

    expect((await pay(s.financeToken, s.payoutId, { mpesaCode: 'QGH7PAYOUT2' })).status).toBe(409);
  });
});

// File: backend/tests/integration/payout-codes.test.ts
// END OF FILE