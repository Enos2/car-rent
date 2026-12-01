// Project: Via Nostra
// File: backend/tests/integration/emails.test.ts
// Purpose: Tests email notifications through the real API and a real test database: an
//          email is sent only to a confirmed, active account that wants it, the person's
//          email settings are respected, security alerts cannot be switched off, and
//          every notification is still saved in the app.

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/db.js';
import { clearOutbox, getOutbox } from '../../src/mail/mailer.js';
import { notify } from '../../src/notifications/service.js';
import {
  api,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

describe.skipIf(!testDatabaseConfigured)('email notifications', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await startTestApp();
    await resetData();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  async function confirmedUser() {
    const user = await createUser({ roles: ['renter'] });
    await pool.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [user.id]);
    return { ...user, token: tokenFor(app, user.id) };
  }

  async function savedInApp(userId: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1`,
      [userId],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('emails a notification with a full link, and still saves it in the app', async () => {
    const user = await confirmedUser();
    clearOutbox();
    await notify({
      userId: user.id,
      kind: 'booking',
      title: 'Your booking is paid',
      body: 'All good.',
      link: '/bookings/abc',
    });
    const mail = getOutbox();
    expect(mail).toHaveLength(1);
    expect(mail[0]?.to).toBe(user.email);
    expect(mail[0]?.subject).toContain('Your booking is paid');
    expect(mail[0]?.text).toContain('http://localhost:3000/bookings/abc');
    expect(await savedInApp(user.id)).toBe(1);
  });

  it('respects the email settings, but never for security alerts', async () => {
    const user = await confirmedUser();

    const defaults = await api(app, { method: 'GET', url: '/account/email-preferences', token: user.token });
    expect(defaults.status).toBe(200);
    const byKind: Record<string, boolean> = Object.fromEntries(
      defaults.body.items.map((item: { kind: string; emailEnabled: boolean }) => [item.kind, item.emailEnabled]),
    );
    expect(byKind.booking).toBe(true);
    expect(byKind.review).toBe(false);
    expect(byKind.security).toBe(true);

    clearOutbox();
    await notify({ userId: user.id, kind: 'review', title: 'A review', body: 'Five stars.' });
    expect(getOutbox()).toHaveLength(0);

    const saved = await api(app, {
      method: 'PUT',
      url: '/account/email-preferences',
      token: user.token,
      body: { preferences: { review: true, booking: false } },
    });
    expect(saved.status).toBe(200);

    await notify({ userId: user.id, kind: 'review', title: 'A review', body: 'Five stars.' });
    expect(getOutbox()).toHaveLength(1);
    await notify({ userId: user.id, kind: 'booking', title: 'A booking', body: 'Booked.' });
    expect(getOutbox()).toHaveLength(1);
    expect(await savedInApp(user.id)).toBe(3);

    // Security alerts cannot be switched off.
    expect(
      (
        await api(app, {
          method: 'PUT',
          url: '/account/email-preferences',
          token: user.token,
          body: { preferences: { security: false } },
        })
      ).status,
    ).toBe(400);

    const allOff = await api(app, {
      method: 'PUT',
      url: '/account/email-preferences',
      token: user.token,
      body: {
        preferences: {
          booking: false,
          verification: false,
          car: false,
          payout: false,
          dispute: false,
          promotion: false,
          review: false,
          report: false,
        },
      },
    });
    expect(allOff.status).toBe(200);
    clearOutbox();
    await notify({ userId: user.id, kind: 'security', title: 'Password changed', body: 'It was you?' });
    expect(getOutbox()).toHaveLength(1);
  });

  it('refuses a setting that does not exist', async () => {
    const user = await confirmedUser();
    const result = await api(app, {
      method: 'PUT',
      url: '/account/email-preferences',
      token: user.token,
      body: { preferences: { nonsense: true } },
    });
    expect(result.status).toBe(400);
    expect((await api(app, { method: 'GET', url: '/account/email-preferences' })).status).toBe(401);
  });

  it('does not email unconfirmed or disabled accounts, but still saves the notification', async () => {
    const unconfirmed = await createUser({ roles: ['renter'] });
    const disabled = await confirmedUser();
    await pool.query(`UPDATE users SET is_active = false WHERE id = $1`, [disabled.id]);

    clearOutbox();
    await notify({ userId: unconfirmed.id, kind: 'booking', title: 'Hello', body: 'Hello.' });
    await notify({ userId: disabled.id, kind: 'booking', title: 'Hello', body: 'Hello.' });
    expect(getOutbox()).toHaveLength(0);
    expect(await savedInApp(unconfirmed.id)).toBe(1);
  });

  it('does not email a kind that is not known', async () => {
    const user = await confirmedUser();
    clearOutbox();
    await notify({ userId: user.id, kind: 'made-up-kind', title: 'Hello', body: 'Hello.' });
    expect(getOutbox()).toHaveLength(0);
    expect(await savedInApp(user.id)).toBe(1);
  });
});

// File: backend/tests/integration/emails.test.ts
// END OF FILE