// Project: Via Nostra
// File: backend/tests/integration/push.test.ts
// Purpose: Tests push notifications through the real API and a real test database: a
//          notification reaches a registered phone, only the right kinds are pushed, a
//          logout, a password change or a suspension stops them, an address moves to the
//          new person when a phone changes hands, and bad addresses are refused.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import { notify } from '../../src/notifications/service.js';
import { clearPushOutbox, getPushOutbox } from '../../src/push/expo.js';
import {
  api,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
} from '../helpers/db.js';

const PASSWORD = 'Passw0rd-123';
const PHONE = { name: 'Test phone', platform: 'android' } as const;

describe.skipIf(!testDatabaseConfigured)('push notifications', () => {
  let app: FastifyInstance;
  let counter = 0;

  beforeAll(async () => {
    app = await startTestApp();
    await resetData();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  function newToken(): string {
    counter += 1;
    return `ExponentPushToken[test${String(Date.now()).slice(-8)}x${counter}abcdef]`;
  }

  async function signUp(withDevice = true) {
    const email = `push${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.example`;
    const result = await api(app, {
      method: 'POST',
      url: '/auth/register',
      body: {
        email,
        password: PASSWORD,
        fullName: 'Push Tester',
        accountType: 'individual',
        roles: ['renter'],
        acceptTerms: true,
        ...(withDevice ? { device: PHONE } : {}),
      },
    });
    expect(result.status).toBe(201);
    return { email, id: result.body.user.id as string, access: result.body.accessToken as string };
  }

  const register = (access: string, token: string) =>
    api(app, { method: 'POST', url: '/account/push-token', token: access, body: { token, platform: 'android' } });

  const ring = (userId: string, kind = 'booking') =>
    notify({ userId, kind, title: 'Your booking is paid', body: 'All good.', link: '/bookings/abc' });

  it('sends a push to a registered phone, with a link inside the app', async () => {
    const person = await signUp();
    const token = newToken();
    expect((await register(person.access, token)).status).toBe(200);

    clearPushOutbox();
    await ring(person.id);
    const sent = getPushOutbox();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: token, title: 'Your booking is paid', data: { link: '/bookings/abc' } });

    clearPushOutbox();
    await notify({ userId: person.id, kind: 'booking', title: 'T', body: 'B', link: 'https://evil.example' });
    expect(getPushOutbox()[0]?.data.link).toBeNull();
  });

  it('does not push reviews and reports, and does not push without a phone', async () => {
    const person = await signUp();
    expect((await register(person.access, newToken())).status).toBe(200);
    clearPushOutbox();
    await ring(person.id, 'review');
    await ring(person.id, 'report');
    expect(getPushOutbox()).toHaveLength(0);

    const other = await signUp();
    await ring(other.id);
    expect(getPushOutbox()).toHaveLength(0);
  });

  it('refuses a bad address and needs a login', async () => {
    const person = await signUp();
    expect((await register(person.access, 'not-an-address')).status).toBe(400);
    expect(
      (await api(app, { method: 'POST', url: '/account/push-token', body: { token: newToken(), platform: 'ios' } })).status,
    ).toBe(401);
  });

  it('stops pushing when the phone logs out', async () => {
    const person = await signUp();
    expect((await register(person.access, newToken())).status).toBe(200);
    expect((await api(app, { method: 'POST', url: '/auth/logout', token: person.access })).status).toBe(200);

    clearPushOutbox();
    await ring(person.id);
    expect(getPushOutbox()).toHaveLength(0);
    const left = await pool.query(`SELECT 1 FROM push_tokens WHERE user_id = $1`, [person.id]);
    expect(left.rowCount).toBe(0);
  });

  it('stops pushing on every phone when the password changes', async () => {
    const person = await signUp();
    expect((await register(person.access, newToken())).status).toBe(200);
    const changed = await api(app, {
      method: 'POST',
      url: '/account/change-password',
      token: person.access,
      body: { currentPassword: PASSWORD, newPassword: 'Brand-new-9pass' },
    });
    expect(changed.status).toBe(200);

    clearPushOutbox();
    await ring(person.id);
    expect(getPushOutbox()).toHaveLength(0);
  });

  it('moves an address to the new person when a phone changes hands', async () => {
    const first = await signUp();
    const second = await signUp();
    const token = newToken();
    expect((await register(first.access, token)).status).toBe(200);
    expect((await register(second.access, token)).status).toBe(200);

    clearPushOutbox();
    await ring(first.id);
    expect(getPushOutbox()).toHaveLength(0);
    await ring(second.id);
    expect(getPushOutbox()).toHaveLength(1);
  });

  it('lets a person turn it off, and never sends to a suspended account', async () => {
    const person = await signUp();
    const token = newToken();
    expect((await register(person.access, token)).status).toBe(200);
    const removed = await api(app, {
      method: 'POST',
      url: '/account/push-token/remove',
      token: person.access,
      body: { token },
    });
    expect(removed.status).toBe(200);
    clearPushOutbox();
    await ring(person.id);
    expect(getPushOutbox()).toHaveLength(0);

    const suspended = await signUp();
    expect((await register(suspended.access, newToken())).status).toBe(200);
    await pool.query(`UPDATE users SET is_active = false WHERE id = $1`, [suspended.id]);
    clearPushOutbox();
    await ring(suspended.id);
    expect(getPushOutbox()).toHaveLength(0);
  });

  it('keeps only the ten most recent phones of a person', async () => {
    const person = await signUp();
    for (let count = 0; count < 12; count += 1) {
      expect((await register(person.access, newToken())).status).toBe(200);
    }
    const rows = await pool.query(`SELECT 1 FROM push_tokens WHERE user_id = $1`, [person.id]);
    expect(rows.rowCount).toBe(10);
  });
});

// File: backend/tests/integration/push.test.ts
// END OF FILE