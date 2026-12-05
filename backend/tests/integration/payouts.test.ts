// Project: Via Nostra
// File: backend/tests/integration/payouts.test.ts
// Purpose: Tests owner payouts through the real API and a real test database: an owner is
//          told at once about a payout request with the destination hidden, a refused
//          request sends no alert, finance staff cannot approve their own payout, and two
//          requests made at the same moment can never spend the same money twice.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import {
  api,
  createUser,
  ledgerTotal,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('owner payouts', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // Puts earnings in the owner's balance with a balanced pair of ledger entries.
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

  async function notificationsFor(userId: string, title: string) {
    const result = await pool.query<{ kind: string; body: string }>(
      `SELECT kind, body FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows;
  }

  const payout = (token: string, amountMinor: number, destination = 'M-Pesa 0712345678') =>
    api(app, {
      method: 'POST',
      url: '/payouts',
      token,
      body: { amountMinor, currency: 'USD', destination },
    });

  it('tells the owner at once, and hides all but the end of the destination', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    await giveBalance(owner.id, 5000);

    const result = await payout(tokenFor(app, owner.id), 3000);
    expect(result.status).toBe(201);

    const alerts = await notificationsFor(owner.id, 'You asked for a payout');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.kind).toBe('security');
    expect(alerts[0]?.body).toContain('30.00 USD');
    expect(alerts[0]?.body).toContain('5678');
    expect(alerts[0]?.body).not.toContain('0712345678');
  });

  it('sends no alert when the request is refused', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    await giveBalance(owner.id, 5000);

    const result = await payout(tokenFor(app, owner.id), 9000);
    expect(result.status).toBe(400);
    expect(result.body.availableMinor).toBe(5000);
    expect(await notificationsFor(owner.id, 'You asked for a payout')).toHaveLength(0);
  });

  it('never lets two requests at the same moment spend the same money', async () => {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    await giveBalance(owner.id, 5000);
    const token = tokenFor(app, owner.id);

    const results = await Promise.all([payout(token, 4000), payout(token, 4000)]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 400]);

    const rows = await pool.query(`SELECT 1 FROM payouts WHERE owner_id = $1`, [owner.id]);
    expect(rows.rowCount).toBe(1);
    expect(await ledgerTotal()).toBe(0);
  });

  it('does not let finance staff approve their own payout', async () => {
    await resetData();
    const both = await createUser({ roles: ['owner', 'finance_admin'] });
    await giveBalance(both.id, 5000);
    const token = tokenFor(app, both.id);

    const requested = await payout(token, 2000);
    expect(requested.status).toBe(201);
    const payoutId = requested.body.payout.id as string;

    const own = await api(app, { method: 'POST', url: `/admin/payouts/${payoutId}/pay`, token });
    expect(own.status).toBe(403);

    const other = await createUser({ roles: ['finance_admin'] });
    const paid = await api(app, {
      method: 'POST',
      url: `/admin/payouts/${payoutId}/pay`,
      token: tokenFor(app, other.id),
    });
    expect(paid.status).toBe(200);
    expect(await ledgerTotal()).toBe(0);
  });

  it('keeps payouts to verified owners', async () => {
    await resetData();
    const unverified = await createUser({ roles: ['owner'], verified: false });
    const renter = await createUser({ roles: ['renter'] });
    expect((await payout(tokenFor(app, unverified.id), 1000)).status).toBe(403);
    expect((await payout(tokenFor(app, renter.id), 1000)).status).toBe(403);
    expect((await api(app, { method: 'POST', url: '/payouts', body: {} })).status).toBe(401);
  });
});

// File: backend/tests/integration/payouts.test.ts
// END OF FILE