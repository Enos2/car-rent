// Project: Via Nostra
// File: backend/tests/integration/sessions.test.ts
// Purpose: Tests app logins through the real API and a real test database: a phone gets
//          a refresh token, each refresh gives a new one, a repeat within seconds still
//          works, a copied old token ends the session and tells the person, logging out
//          and ending a device work, a password change ends every device, and suspended
//          or expired logins cannot be refreshed. The website's login stays as it was.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSession } from '../../src/auth/device-sessions.js';
import { pool } from '../../src/db.js';
import {
  api,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
} from '../helpers/db.js';

const PASSWORD = 'Passw0rd-123';
const PHONE = { name: 'Test phone', platform: 'android' } as const;
const TABLET = { name: 'Test tablet', platform: 'ios' } as const;

describe.skipIf(!testDatabaseConfigured)('app sessions', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
    await resetData();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function signUp(device?: { name: string; platform: string }) {
    const email = `app${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.example`;
    const result = await api(app, {
      method: 'POST',
      url: '/auth/register',
      body: {
        email,
        password: PASSWORD,
        fullName: 'App Tester',
        accountType: 'individual',
        roles: ['renter'],
        acceptTerms: true,
        ...(device ? { device } : {}),
      },
    });
    expect(result.status).toBe(201);
    return {
      email,
      id: result.body.user.id as string,
      access: result.body.accessToken as string,
      refresh: result.body.refreshToken as string,
      sessionId: result.body.sessionId as string,
    };
  }

  const login = (email: string, device?: { name: string; platform: string }) =>
    api(app, {
      method: 'POST',
      url: '/auth/login',
      body: { email, password: PASSWORD, ...(device ? { device } : {}) },
    });

  const refresh = (refreshToken: string) =>
    api(app, { method: 'POST', url: '/auth/refresh', body: { refreshToken } });

  const me = (token: string) => api(app, { method: 'GET', url: '/auth/me', token });

  async function notes(userId: string, title: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('gives an app login a refresh token and shows the device in the list', async () => {
    const person = await signUp(PHONE);
    expect(person.refresh.startsWith('vnr_')).toBe(true);
    expect((await me(person.access)).status).toBe(200);

    const list = await api(app, { method: 'GET', url: '/account/sessions', token: person.access });
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      id: person.sessionId,
      deviceName: 'Test phone',
      platform: 'android',
      current: true,
    });
  });

  it('leaves the website login exactly as it was, with no refresh token', async () => {
    const person = await signUp();
    expect(person.refresh).toBeUndefined();
    const result = await login(person.email);
    expect(result.status).toBe(200);
    expect(result.body.refreshToken).toBeUndefined();
    expect(result.body.sessionId).toBeUndefined();
    expect((await me(result.body.accessToken)).status).toBe(200);
  });

  it('gives a new refresh token each time, and forgives a repeat within seconds', async () => {
    const person = await signUp(PHONE);
    const first = await refresh(person.refresh);
    expect(first.status).toBe(200);
    expect(first.body.refreshToken).not.toBe(person.refresh);
    expect(first.body.sessionId).toBe(person.sessionId);
    expect((await me(first.body.accessToken)).status).toBe(200);

    // The reply got lost on a bad connection, so the phone tries the same token again a
    // moment later. It still works, and gives another fresh token.
    const retry = await refresh(person.refresh);
    expect(retry.status).toBe(200);
    expect(retry.body.refreshToken).not.toBe(first.body.refreshToken);
    expect((await me(retry.body.accessToken)).status).toBe(200);
    expect((await refresh(retry.body.refreshToken)).status).toBe(200);
  });

  it('ends the whole session and tells the person when an old token is used again later', async () => {
    const person = await signUp(PHONE);
    const rotated = await refresh(person.refresh);
    expect(rotated.status).toBe(200);
    await pool.query(`UPDATE refresh_tokens SET used_at = now() - interval '1 minute' WHERE used_at IS NOT NULL`);

    const stolen = await refresh(person.refresh);
    expect(stolen.status).toBe(401);
    expect(stolen.body.message).toContain('for your safety');

    expect((await me(rotated.body.accessToken)).status).toBe(401);
    expect((await refresh(rotated.body.refreshToken)).status).toBe(401);
    expect(await notes(person.id, 'Your app login was ended for safety')).toBe(1);

    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'account.refresh_token_reuse'`);
    expect(audit.rowCount).toBeGreaterThan(0);
  });

  it('logs out a device, and keeps the others', async () => {
    const person = await signUp(PHONE);
    const tablet = await login(person.email, TABLET);
    expect(tablet.status).toBe(200);

    expect((await api(app, { method: 'POST', url: '/auth/logout', token: person.access })).status).toBe(200);
    expect((await me(person.access)).status).toBe(401);
    expect((await refresh(person.refresh)).status).toBe(401);
    expect((await me(tablet.body.accessToken)).status).toBe(200);
  });

  it('lists the devices and lets one end another, but nobody else\'s', async () => {
    const person = await signUp(PHONE);
    const tablet = await login(person.email, TABLET);

    const list = await api(app, { method: 'GET', url: '/account/sessions', token: person.access });
    expect(list.body.items).toHaveLength(2);
    expect(list.body.items.filter((item: { current: boolean }) => item.current)).toHaveLength(1);

    const stranger = await signUp(PHONE);
    const refused = await api(app, {
      method: 'DELETE',
      url: `/account/sessions/${person.sessionId}`,
      token: stranger.access,
    });
    expect(refused.status).toBe(404);

    const ended = await api(app, {
      method: 'DELETE',
      url: `/account/sessions/${tablet.body.sessionId}`,
      token: person.access,
    });
    expect(ended.status).toBe(200);
    expect((await me(tablet.body.accessToken)).status).toBe(401);
    expect((await refresh(tablet.body.refreshToken)).status).toBe(401);
    expect((await me(person.access)).status).toBe(200);
    expect(
      (await api(app, { method: 'DELETE', url: `/account/sessions/${tablet.body.sessionId}`, token: person.access })).status,
    ).toBe(404);
  });

  it('ends every device when the password changes', async () => {
    const person = await signUp(PHONE);
    const tablet = await login(person.email, TABLET);

    const changed = await api(app, {
      method: 'POST',
      url: '/account/change-password',
      token: person.access,
      body: { currentPassword: PASSWORD, newPassword: 'Brand-new-9pass' },
    });
    expect(changed.status).toBe(200);

    expect((await me(person.access)).status).toBe(401);
    expect((await me(tablet.body.accessToken)).status).toBe(401);
    expect((await refresh(person.refresh)).status).toBe(401);
    expect((await refresh(tablet.body.refreshToken)).status).toBe(401);
  });

  it('does not refresh for a suspended account or an expired session', async () => {
    const suspended = await signUp(PHONE);
    await pool.query(`UPDATE users SET is_active = false WHERE id = $1`, [suspended.id]);
    expect((await refresh(suspended.refresh)).status).toBe(401);
    expect((await me(suspended.access)).status).toBe(401);

    const expired = await signUp(PHONE);
    await pool.query(`UPDATE auth_sessions SET expires_at = now() - interval '1 minute' WHERE user_id = $1`, [
      expired.id,
    ]);
    expect((await refresh(expired.refresh)).status).toBe(401);
    expect((await me(expired.access)).status).toBe(401);
  });

  it('refuses a broken or made-up refresh token', async () => {
    expect((await refresh('garbage')).status).toBe(400);
    expect((await refresh(`vnr_${'A'.repeat(64)}`)).status).toBe(401);
    expect((await api(app, { method: 'POST', url: '/auth/refresh', body: {} })).status).toBe(400);
  });

  it('keeps only the ten most recent devices', async () => {
    const user = await createUser({ roles: ['renter'] });
    const created: string[] = [];
    for (let count = 0; count < 12; count += 1) {
      created.push((await createSession(user.id, PHONE, null)).sessionId);
    }
    const active = await pool.query<{ id: string }>(
      `SELECT id FROM auth_sessions WHERE user_id = $1 AND revoked_at IS NULL`,
      [user.id],
    );
    expect(active.rows).toHaveLength(10);
    const first = await pool.query<{ revoked_reason: string | null }>(
      `SELECT revoked_reason FROM auth_sessions WHERE id = $1`,
      [created[0]],
    );
    expect(first.rows[0]?.revoked_reason).toBe('too_many_devices');
  });
});

// File: backend/tests/integration/sessions.test.ts
// END OF FILE