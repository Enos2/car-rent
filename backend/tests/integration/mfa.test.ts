// Project: Via Nostra
// File: backend/tests/integration/mfa.test.ts
// Purpose: Tests two-factor login through the real API and a real test database: setup
//          and turning it on, a password alone never giving a login, a code working
//          once, recovery codes working once, five wrong codes ending a login attempt,
//          staff being required to use it, and an account deletion erasing the secret.

import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import { generateTotp } from '../../src/mfa/totp.js';
import {
  api,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

const PASSWORD = 'Passw0rd-123';

describe.skipIf(!testDatabaseConfigured)('two-factor login', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
    await resetData();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  afterEach(() => {
    process.env.STAFF_MFA = 'optional';
  });

  async function signUp() {
    const email = `mfa${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.example`;
    const result = await api(app, {
      method: 'POST',
      url: '/auth/register',
      body: {
        email,
        password: PASSWORD,
        fullName: 'Mfa Tester',
        accountType: 'individual',
        roles: ['renter'],
        acceptTerms: true,
      },
    });
    expect(result.status).toBe(201);
    return { email, id: result.body.user.id as string, token: result.body.accessToken as string };
  }

  async function turnOn(token: string) {
    const setup = await api(app, { method: 'POST', url: '/account/mfa/setup', token });
    expect(setup.status).toBe(200);
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    const secret = setup.body.secret as string;
    // Older logins end by whole seconds, so let the second of the first login pass.
    await new Promise((done) => setTimeout(done, 1100));
    const enabled = await api(app, {
      method: 'POST',
      url: '/account/mfa/enable',
      token,
      body: { code: generateTotp(secret) },
    });
    expect(enabled.status).toBe(200);
    return {
      secret,
      recoveryCodes: enabled.body.recoveryCodes as string[],
      token: enabled.body.accessToken as string,
    };
  }

  const login = (email: string) =>
    api(app, { method: 'POST', url: '/auth/login', body: { email, password: PASSWORD } });

  const verify = (mfaToken: string, code: string) =>
    api(app, { method: 'POST', url: '/auth/mfa/verify', body: { mfaToken, code } });

  // The code of the next 30-second window: allowed, and newer than the one used to turn it on.
  const nextCode = (secret: string) => generateTotp(secret, Date.now() + 30_000);

  it('turns on, then needs a code after the password, and each code works once', async () => {
    const person = await signUp();
    const on = await turnOn(person.token);
    expect(on.recoveryCodes).toHaveLength(8);

    const me = await api(app, { method: 'GET', url: '/auth/me', token: on.token });
    expect(me.body.user.mfaEnabled).toBe(true);
    expect((await api(app, { method: 'GET', url: '/auth/me', token: person.token })).status).toBe(401);

    // The password alone never gives a login.
    const first = await login(person.email);
    expect(first.status).toBe(200);
    expect(first.body.mfaRequired).toBe(true);
    expect(first.body.accessToken).toBeUndefined();

    expect((await verify(first.body.mfaToken, '000000')).status).toBe(401);

    const code = nextCode(on.secret);
    const good = await verify(first.body.mfaToken, code);
    expect(good.status).toBe(200);
    expect((await api(app, { method: 'GET', url: '/auth/me', token: good.body.accessToken })).status).toBe(200);

    // The same code cannot be used again, and neither can an older one.
    const second = await login(person.email);
    expect((await verify(second.body.mfaToken, code)).status).toBe(401);
    expect((await verify(second.body.mfaToken, generateTotp(on.secret))).status).toBe(401);
  });

  it('lets a recovery code work once', async () => {
    const person = await signUp();
    const on = await turnOn(person.token);
    const code = on.recoveryCodes[0] ?? '';

    const first = await login(person.email);
    expect((await verify(first.body.mfaToken, code.toLowerCase())).status).toBe(200);

    const second = await login(person.email);
    expect((await verify(second.body.mfaToken, code)).status).toBe(401);

    const state = await api(app, { method: 'GET', url: '/account/mfa', token: on.token });
    expect(state.body.recoveryCodesLeft).toBe(7);
  });

  it('ends a login attempt after five wrong codes', async () => {
    const person = await signUp();
    const on = await turnOn(person.token);
    const attempt = await login(person.email);

    for (let count = 0; count < 5; count += 1) {
      expect((await verify(attempt.body.mfaToken, '000000')).status).toBe(401);
    }
    expect((await verify(attempt.body.mfaToken, nextCode(on.secret))).status).toBe(401);
  });

  it('rejects a made-up login attempt', async () => {
    expect((await verify('A'.repeat(43), '123456')).status).toBe(401);
  });

  it('makes staff turn it on, and does not let them turn it off', async () => {
    const staff = await createUser({ roles: ['hub_manager'] });
    const staffToken = tokenFor(app, staff.id);
    process.env.STAFF_MFA = 'required';

    const blocked = await api(app, { method: 'GET', url: '/admin/hubs', token: staffToken });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('mfa_setup_required');

    const state = await api(app, { method: 'GET', url: '/account/mfa', token: staffToken });
    expect(state.status).toBe(200);
    expect(state.body.required).toBe(true);
    expect(state.body.enabled).toBe(false);

    const on = await turnOn(staffToken);
    expect((await api(app, { method: 'GET', url: '/admin/hubs', token: on.token })).status).toBe(200);

    const off = await api(app, {
      method: 'POST',
      url: '/account/mfa/disable',
      token: on.token,
      body: { password: PASSWORD, code: on.recoveryCodes[0] ?? '' },
    });
    expect(off.status).toBe(403);
  });

  it('lets an ordinary person turn it off with their password and a code', async () => {
    const person = await signUp();
    const on = await turnOn(person.token);

    const wrongPassword = await api(app, {
      method: 'POST',
      url: '/account/mfa/disable',
      token: on.token,
      body: { password: 'Wrong-password-1', code: on.recoveryCodes[0] ?? '' },
    });
    expect(wrongPassword.status).toBe(400);

    const off = await api(app, {
      method: 'POST',
      url: '/account/mfa/disable',
      token: on.token,
      body: { password: PASSWORD, code: on.recoveryCodes[0] ?? '' },
    });
    expect(off.status).toBe(200);

    const after = await login(person.email);
    expect(after.status).toBe(200);
    expect(after.body.accessToken).toBeTruthy();
    expect(after.body.mfaRequired).toBeUndefined();
  });

  it('refuses a wrong code when turning it on', async () => {
    const person = await signUp();
    const setup = await api(app, { method: 'POST', url: '/account/mfa/setup', token: person.token });
    expect(setup.status).toBe(200);
    const bad = await api(app, {
      method: 'POST',
      url: '/account/mfa/enable',
      token: person.token,
      body: { code: '000000' },
    });
    expect(bad.status).toBe(400);
    const state = await api(app, { method: 'GET', url: '/account/mfa', token: person.token });
    expect(state.body.enabled).toBe(false);
  });

  it('erases the secret and the recovery codes when an account is deleted', async () => {
    const person = await signUp();
    await turnOn(person.token);

    await pool.query(`UPDATE users SET deleted_at = now() WHERE id = $1`, [person.id]);
    const user = await pool.query(
      `SELECT totp_secret_enc, totp_enabled_at FROM users WHERE id = $1`,
      [person.id],
    );
    expect(user.rows[0].totp_secret_enc).toBeNull();
    expect(user.rows[0].totp_enabled_at).toBeNull();
    const codes = await pool.query(`SELECT 1 FROM mfa_recovery_codes WHERE user_id = $1`, [person.id]);
    expect(codes.rowCount).toBe(0);
  });
});

// File: backend/tests/integration/mfa.test.ts
// END OF FILE