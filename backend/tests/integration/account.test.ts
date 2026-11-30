// Project: Via Nostra
// File: backend/tests/integration/account.test.ts
// Purpose: Tests account security through the real API and a real test database:
//          the email confirmation link, forgot and reset password, ending old sessions
//          on a password change, the account lock, downloading your data, and deleting
//          an account only when it is safe to.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { clearOutbox, getOutbox } from '../../src/mail/mailer.js';
import {
  api,
  createHub,
  createLiveCar,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
} from '../helpers/db.js';

const PASSWORD = 'Passw0rd-123';
const NEW_PASSWORD = 'Brand-new-9pass';

// Old login tokens stop working one second after a password change, so tests wait a little.
const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

describe.skipIf(!testDatabaseConfigured)('account security', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
    await resetData();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function signUp(roles: string[] = ['renter']) {
    const email = `acct${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.example`;
    const result = await api(app, {
      method: 'POST',
      url: '/auth/register',
      body: {
        email,
        password: PASSWORD,
        fullName: 'Account Tester',
        accountType: 'individual',
        roles,
        acceptTerms: true,
      },
    });
    expect(result.status).toBe(201);
    return { email, id: result.body.user.id as string, token: result.body.accessToken as string };
  }

  function lastTokenInEmail(): string {
    const mail = getOutbox().at(-1);
    const match = mail?.text.match(/token=([A-Za-z0-9_-]+)/);
    if (!match?.[1]) {
      throw new Error('There is no link token in the last email');
    }
    return match[1];
  }

  function login(email: string, password: string) {
    return api(app, { method: 'POST', url: '/auth/login', body: { email, password } });
  }

  it('sends a confirmation link at sign-up that works once', async () => {
    clearOutbox();
    const person = await signUp();
    expect(getOutbox()).toHaveLength(1);
    expect(getOutbox()[0]?.to).toBe(person.email);
    const token = lastTokenInEmail();

    const before = await api(app, { method: 'GET', url: '/account/profile', token: person.token });
    expect(before.body.profile.emailVerified).toBe(false);

    expect((await api(app, { method: 'POST', url: '/auth/verify-email', body: { token } })).status).toBe(200);
    expect((await api(app, { method: 'POST', url: '/auth/verify-email', body: { token } })).status).toBe(400);

    const after = await api(app, { method: 'GET', url: '/account/profile', token: person.token });
    expect(after.body.profile.emailVerified).toBe(true);
  });

  it('keeps an unconfirmed email from submitting identity documents', async () => {
    clearOutbox();
    const person = await signUp();
    const blocked = await api(app, { method: 'POST', url: '/verification/submit', token: person.token });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toContain('verify your email');

    await api(app, { method: 'POST', url: '/auth/verify-email', body: { token: lastTokenInEmail() } });
    const allowed = await api(app, { method: 'POST', url: '/verification/submit', token: person.token });
    expect(allowed.status).toBe(409);
  });

  it('resets a forgotten password, ends old sessions and lifts the lock', async () => {
    const person = await signUp();
    clearOutbox();
    await pause(1100);

    expect((await api(app, { method: 'POST', url: '/auth/forgot-password', body: { email: person.email } })).status).toBe(200);
    expect(getOutbox()).toHaveLength(1);
    const token = lastTokenInEmail();

    expect((await api(app, { method: 'POST', url: '/auth/reset-password', body: { token, password: 'weak' } })).status).toBe(400);
    expect((await api(app, { method: 'POST', url: '/auth/reset-password', body: { token, password: NEW_PASSWORD } })).status).toBe(200);
    expect((await api(app, { method: 'POST', url: '/auth/reset-password', body: { token, password: NEW_PASSWORD } })).status).toBe(400);

    expect((await api(app, { method: 'GET', url: '/auth/me', token: person.token })).status).toBe(401);
    expect((await login(person.email, PASSWORD)).status).toBe(401);
    expect((await login(person.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('never reveals whether an email has an account', async () => {
    clearOutbox();
    const unknown = await api(app, {
      method: 'POST',
      url: '/auth/forgot-password',
      body: { email: 'nobody-here@test.example' },
    });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ ok: true });
    expect(getOutbox()).toHaveLength(0);
  });

  it('rejects a made-up reset link', async () => {
    const result = await api(app, {
      method: 'POST',
      url: '/auth/reset-password',
      body: { token: 'A'.repeat(43), password: NEW_PASSWORD },
    });
    expect(result.status).toBe(400);
  });

  it('changes a password, ends other sessions and gives this device a new one', async () => {
    const person = await signUp();
    await pause(1100);

    const wrong = await api(app, {
      method: 'POST',
      url: '/account/change-password',
      token: person.token,
      body: { currentPassword: 'Not-my-password-1', newPassword: NEW_PASSWORD },
    });
    expect(wrong.status).toBe(400);

    const weak = await api(app, {
      method: 'POST',
      url: '/account/change-password',
      token: person.token,
      body: { currentPassword: PASSWORD, newPassword: 'weak' },
    });
    expect(weak.status).toBe(400);

    const changed = await api(app, {
      method: 'POST',
      url: '/account/change-password',
      token: person.token,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(changed.status).toBe(200);
    expect((await api(app, { method: 'GET', url: '/auth/me', token: person.token })).status).toBe(401);
    expect((await api(app, { method: 'GET', url: '/auth/me', token: changed.body.accessToken })).status).toBe(200);
    expect((await login(person.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('locks an account after five wrong passwords', async () => {
    const person = await signUp();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await login(person.email, 'Wrong-password-1')).status).toBe(401);
    }
    expect((await login(person.email, PASSWORD)).status).toBe(429);

    await pool.query(`UPDATE users SET locked_until = NULL WHERE id = $1`, [person.id]);
    expect((await login(person.email, PASSWORD)).status).toBe(200);
  });

  it('lets a person download their data without any password', async () => {
    const person = await signUp();
    const result = await api(app, { method: 'GET', url: '/account/export', token: person.token });
    expect(result.status).toBe(200);
    expect(result.body.profile.email).toBe(person.email);
    const text = JSON.stringify(result.body).toLowerCase();
    expect(text).not.toContain('passwordhash');
    expect(text).not.toContain('password_hash');
    expect((await api(app, { method: 'GET', url: '/account/export' })).status).toBe(401);
  });

  it('refuses to delete an account with an unfinished booking, then erases it when safe', async () => {
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    const renter = await signUp();
    await pool.query(`UPDATE users SET verification_status = 'verified', phone = '+254700000000' WHERE id = $1`, [
      renter.id,
    ]);

    const startDate = addDaysIso(todayIso(), 3);
    const booked = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: renter.token,
      body: { carId: car.id, startDate, endDate: addDaysIso(startDate, 1) },
    });
    expect(booked.status).toBe(201);
    const bookingId = booked.body.booking.id as string;

    const blocked = await api(app, {
      method: 'POST',
      url: '/account/delete',
      token: renter.token,
      body: { password: PASSWORD, confirm: 'DELETE' },
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.problems.length).toBeGreaterThan(0);

    await api(app, {
      method: 'POST',
      url: `/bookings/${bookingId}/cancel`,
      token: renter.token,
      body: { reason: 'I am deleting my account' },
    });

    const wrongPassword = await api(app, {
      method: 'POST',
      url: '/account/delete',
      token: renter.token,
      body: { password: 'Wrong-password-1', confirm: 'DELETE' },
    });
    expect(wrongPassword.status).toBe(400);

    const deleted = await api(app, {
      method: 'POST',
      url: '/account/delete',
      token: renter.token,
      body: { password: PASSWORD, confirm: 'DELETE' },
    });
    expect(deleted.status).toBe(200);

    expect((await login(renter.email, PASSWORD)).status).toBe(401);
    expect((await api(app, { method: 'GET', url: '/auth/me', token: renter.token })).status).toBe(401);

    const row = await pool.query<{ email: string; full_name: string; phone: string | null }>(
      `SELECT email, full_name, phone FROM users WHERE id = $1`,
      [renter.id],
    );
    expect(row.rows[0]?.email).toMatch(/^deleted-.*@deleted\.invalid$/);
    expect(row.rows[0]?.full_name).toBe('Deleted user');
    expect(row.rows[0]?.phone).toBeNull();

    // The booking record stays, because financial records must be kept.
    const booking = await pool.query(`SELECT 1 FROM bookings WHERE id = $1`, [bookingId]);
    expect(booking.rowCount).toBe(1);
  });
});

// File: backend/tests/integration/account.test.ts
// END OF FILE