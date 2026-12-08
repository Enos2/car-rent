// Project: Via Nostra
// File: backend/tests/integration/admin-safeguards.test.ts
// Purpose: Tests the safeguards on staff ranks and suspension through the real API and a
//          real test database: two super admins removing each other at the same moment
//          can never leave the site without one, a deleted account cannot be
//          reactivated, ranks cannot be given to an inactive account (but can be taken
//          from one), and the ordinary changes still work.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import {
  api,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
  type TestUser,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('staff rank and suspension safeguards', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  const setRoles = (actor: TestUser, target: TestUser, staffRoles: string[]) =>
    api(app, {
      method: 'PATCH',
      url: `/admin/users/${target.id}/staff-roles`,
      token: tokenFor(app, actor.id),
      body: { staffRoles },
    });

  const setActive = (actor: TestUser, target: TestUser, isActive: boolean, reason = 'Testing the safeguards') =>
    api(app, {
      method: 'PATCH',
      url: `/admin/users/${target.id}/active`,
      token: tokenFor(app, actor.id),
      body: { isActive, reason },
    });

  async function activeSuperAdmins(): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM users WHERE is_active = true AND 'super_admin' = ANY(roles)`,
    );
    return result.rows[0]?.count ?? 0;
  }

  it('never lets two super admins remove each other at the same moment', async () => {
    await resetData();
    const a = await createUser({ roles: ['super_admin'] });
    const b = await createUser({ roles: ['super_admin'] });

    const results = await Promise.all([setRoles(a, b, []), setRoles(b, a, [])]);
    const statuses = results.map((result) => result.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 403 || status === 409)).toHaveLength(1);
    expect(await activeSuperAdmins()).toBe(1);
  });

  it('never lets one super admin suspend the other while that one demotes the first', async () => {
    await resetData();
    const a = await createUser({ roles: ['super_admin'] });
    const b = await createUser({ roles: ['super_admin'] });

    const results = await Promise.all([setActive(a, b, false), setRoles(b, a, [])]);
    const statuses = results.map((result) => result.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 403 || status === 409)).toHaveLength(1);
    expect(await activeSuperAdmins()).toBe(1);
  });

  it('still lets a super admin give and take staff ranks and suspend and reactivate', async () => {
    await resetData();
    const boss = await createUser({ roles: ['super_admin'] });
    const person = await createUser({ roles: ['renter'] });

    const granted = await setRoles(boss, person, ['support_agent']);
    expect(granted.status).toBe(200);
    expect(granted.body.user.roles).toContain('support_agent');
    expect(granted.body.user.roles).toContain('renter');

    expect((await setActive(boss, person, false)).status).toBe(200);
    expect((await setActive(boss, person, true)).status).toBe(200);

    const removed = await setRoles(boss, person, []);
    expect(removed.status).toBe(200);
    expect(removed.body.user.roles).not.toContain('support_agent');

    expect((await setRoles(boss, boss, [])).status).toBe(400);
    expect((await setActive(boss, boss, false)).status).toBe(400);
  });

  it('demotes a second super admin when the first is still active, and refuses to suspend without a reason', async () => {
    await resetData();
    const a = await createUser({ roles: ['super_admin'] });
    const b = await createUser({ roles: ['super_admin'] });
    expect((await setRoles(a, b, [])).status).toBe(200);
    expect((await setActive(a, b, false, 'x')).status).toBe(400);
  });

  it('does not reactivate a deleted account', async () => {
    await resetData();
    const boss = await createUser({ roles: ['super_admin'] });
    const gone = await createUser({ roles: ['renter'] });
    await pool.query(`UPDATE users SET is_active = false, deleted_at = now() WHERE id = $1`, [gone.id]);

    const result = await setActive(boss, gone, true);
    expect(result.status).toBe(409);
    expect(result.body.message).toContain('deleted');
    const row = await pool.query<{ is_active: boolean }>(`SELECT is_active FROM users WHERE id = $1`, [gone.id]);
    expect(row.rows[0]?.is_active).toBe(false);
  });

  it('does not give staff ranks to an inactive account, but lets ranks be taken from one', async () => {
    await resetData();
    const boss = await createUser({ roles: ['super_admin'] });
    const dormant = await createUser({ roles: ['renter'] });
    await pool.query(`UPDATE users SET is_active = false WHERE id = $1`, [dormant.id]);
    expect((await setRoles(boss, dormant, ['finance_admin'])).status).toBe(409);

    const staff = await createUser({ roles: ['support_agent'] });
    await pool.query(`UPDATE users SET is_active = false WHERE id = $1`, [staff.id]);
    const removed = await setRoles(boss, staff, []);
    expect(removed.status).toBe(200);
    expect(removed.body.user.roles).not.toContain('support_agent');
  });

  it('keeps ranks and suspension to super admins', async () => {
    await resetData();
    const support = await createUser({ roles: ['support_agent'] });
    const person = await createUser({ roles: ['renter'] });
    expect((await setRoles(support, person, ['support_agent'])).status).toBe(403);
    expect((await setActive(support, person, false)).status).toBe(403);
  });
});

// File: backend/tests/integration/admin-safeguards.test.ts
// END OF FILE