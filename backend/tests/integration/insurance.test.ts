// Project: Via Nostra
// File: backend/tests/integration/insurance.test.ts
// Purpose: Tests the insurance expiry watch through the real API and a real test
//          database: owners are warned once at each threshold (and not when a renewal is
//          already waiting), a car is paused when its insurance ends and cannot then be
//          booked or resumed, a renewal is uploaded, opened by staff (audited) and
//          approved so the car goes live again, refused renewals tell the owner why, and
//          staff can neither review their own car nor skip the rules on dates and files.

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDaysIso, todayIso } from '../../src/bookings/rules.js';
import { pool } from '../../src/db.js';
import { runInsuranceWatch } from '../../src/insurance/watch.js';
import {
  api,
  createHub,
  createLiveCar,
  createUser,
  resetData,
  startTestApp,
  stopTestApp,
  testDatabaseConfigured,
  tokenFor,
} from '../helpers/db.js';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

function multipart(content: Buffer, filename = 'policy.pdf', type = 'application/pdf') {
  const boundary = '----vianostra-test-boundary';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, content, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

describe.skipIf(!testDatabaseConfigured)('insurance expiry watch', () => {
  let app: FastifyInstance;
  let sequence = 0;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await stopTestApp(app);
  });

  // The car's insurance ends this many days from today (Nairobi date).
  async function setInsurance(carId: string, daysFromToday: number): Promise<void> {
    await pool.query(
      `INSERT INTO car_documents (car_id, doc_type, storage_key, original_name, mime_type, size_bytes, expires_on)
       VALUES ($1, 'insurance', $2, 'policy.pdf', 'application/pdf', 100,
               (now() AT TIME ZONE 'Africa/Nairobi')::date + $3::int)
       ON CONFLICT (car_id, doc_type) DO UPDATE SET expires_on = EXCLUDED.expires_on`,
      [carId, `test/${randomUUID()}`, daysFromToday],
    );
  }

  async function setup(daysFromToday: number) {
    await resetData();
    const owner = await createUser({ roles: ['owner'] });
    const hub = await createHub();
    const car = await createLiveCar(owner.id, hub.id);
    await setInsurance(car.id, daysFromToday);
    return {
      owner,
      car,
      ownerToken: tokenFor(app, owner.id),
      renterToken: tokenFor(app, (await createUser({ roles: ['renter'] })).id),
      managerToken: tokenFor(app, (await createUser({ roles: ['hub_manager'] })).id),
    };
  }

  const upload = (token: string, carId: string, expiresOn: string, file = multipart(PDF)) => {
    sequence += 1;
    return app.inject({
      method: 'POST',
      url: `/api/v1/cars/${carId}/insurance?expiresOn=${expiresOn}`,
      headers: { authorization: `Bearer ${token}`, 'content-type': file.contentType },
      payload: file.payload,
      remoteAddress: `10.8.${(sequence >> 8) & 255}.${sequence & 255}`,
    });
  };

  const day = (offset: number): string => addDaysIso(todayIso(), offset);

  async function carState(carId: string) {
    const result = await pool.query<{ status: string; insurance_paused: boolean }>(
      `SELECT status::text AS status, insurance_paused FROM cars WHERE id = $1`,
      [carId],
    );
    return result.rows[0];
  }

  async function notes(userId: string, title: string): Promise<number> {
    const result = await pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND title = $2`,
      [userId, title],
    );
    return result.rows[0]?.count ?? 0;
  }

  it('warns the owner once at each threshold, and not when the insurance is far off', async () => {
    const s = await setup(5);
    expect(await runInsuranceWatch()).toEqual({ warned: 1, paused: 0 });
    expect(await notes(s.owner.id, 'The insurance of your car ends soon')).toBe(1);
    expect(await runInsuranceWatch()).toEqual({ warned: 0, paused: 0 });

    // Two days from the end is a new threshold, so one more warning.
    await setInsurance(s.car.id, 2);
    expect(await runInsuranceWatch()).toEqual({ warned: 1, paused: 0 });
    expect(await notes(s.owner.id, 'The insurance of your car ends soon')).toBe(2);

    const far = await setup(60);
    expect(await runInsuranceWatch()).toEqual({ warned: 0, paused: 0 });
    expect(await notes(far.owner.id, 'The insurance of your car ends soon')).toBe(0);
  });

  it('pauses a car when its insurance ends, so it cannot be booked or resumed', async () => {
    const s = await setup(0);
    expect(await runInsuranceWatch()).toEqual({ warned: 0, paused: 1 });
    expect(await carState(s.car.id)).toEqual({ status: 'paused', insurance_paused: true });
    expect(await notes(s.owner.id, 'Your car was paused: its insurance ended')).toBe(1);
    const audit = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'car.paused_insurance_expired'`);
    expect(audit.rowCount).toBe(1);

    const booking = await api(app, {
      method: 'POST',
      url: '/bookings',
      token: s.renterToken,
      body: { carId: s.car.id, startDate: day(3), endDate: day(4) },
    });
    expect(booking.status).toBe(404);

    const resume = await api(app, { method: 'POST', url: `/cars/${s.car.id}/resume`, token: s.ownerToken });
    expect(resume.status).toBe(409);
    expect(resume.body.message).toContain('insurance');

    expect(await runInsuranceWatch()).toEqual({ warned: 0, paused: 0 });
  });

  it('lets an owner resume a car they paused themselves while the insurance is still valid', async () => {
    const s = await setup(40);
    expect((await api(app, { method: 'POST', url: `/cars/${s.car.id}/pause`, token: s.ownerToken })).status).toBe(200);
    expect((await api(app, { method: 'POST', url: `/cars/${s.car.id}/resume`, token: s.ownerToken })).status).toBe(200);
    expect(await carState(s.car.id)).toMatchObject({ status: 'live' });
  });

  it('takes a renewal from the owner, shows it to staff, and approving it puts the car back live', async () => {
    const s = await setup(-2);
    await runInsuranceWatch();
    expect((await carState(s.car.id))?.status).toBe('paused');

    const sent = await upload(s.ownerToken, s.car.id, day(365));
    expect(sent.statusCode).toBe(201);
    const renewalId = JSON.parse(sent.body).renewal.id as string;

    const status = await api(app, { method: 'GET', url: `/cars/${s.car.id}/insurance`, token: s.ownerToken });
    expect(status.body.insurance.expired).toBe(true);
    expect(status.body.pending).toMatchObject({ id: renewalId, expiresOn: day(365) });
    expect(status.body.car.pausedForInsurance).toBe(true);

    const second = await upload(s.ownerToken, s.car.id, day(400));
    expect(second.statusCode).toBe(409);

    const list = await api(app, { method: 'GET', url: '/admin/insurance-renewals', token: s.managerToken });
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.items[0]).toMatchObject({ id: renewalId, newExpiresOn: day(365), pausedForInsurance: true });

    sequence += 1;
    const file = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/insurance-renewals/${renewalId}/file`,
      headers: { authorization: `Bearer ${s.managerToken}` },
      remoteAddress: `10.8.200.${sequence & 255}`,
    });
    expect(file.statusCode).toBe(200);
    expect(String(file.headers['content-type'])).toBe('application/pdf');
    expect(file.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const viewed = await pool.query(`SELECT 1 FROM audit_log WHERE action = 'insurance.document_viewed' AND entity_id = $1`, [renewalId]);
    expect(viewed.rowCount).toBe(1);

    const approved = await api(app, { method: 'POST', url: `/admin/insurance-renewals/${renewalId}/approve`, token: s.managerToken });
    expect(approved.status).toBe(200);
    expect(approved.body.carResumed).toBe(true);
    expect(await carState(s.car.id)).toEqual({ status: 'live', insurance_paused: false });

    const document = await pool.query<{ expires_on: string }>(
      `SELECT to_char(expires_on, 'YYYY-MM-DD') AS expires_on FROM car_documents WHERE car_id = $1 AND doc_type = 'insurance'`,
      [s.car.id],
    );
    expect(document.rows[0]?.expires_on).toBe(day(365));
    expect(await notes(s.owner.id, 'Your insurance renewal was approved')).toBe(1);

    expect((await api(app, { method: 'POST', url: `/admin/insurance-renewals/${renewalId}/approve`, token: s.managerToken })).status).toBe(409);
    expect(await runInsuranceWatch()).toEqual({ warned: 0, paused: 0 });
  });

  it('tells the owner why a renewal was refused, keeps the car paused, and allows a new upload', async () => {
    const s = await setup(-1);
    await runInsuranceWatch();
    const sent = await upload(s.ownerToken, s.car.id, day(300));
    const renewalId = JSON.parse(sent.body).renewal.id as string;

    expect(
      (await api(app, { method: 'POST', url: `/admin/insurance-renewals/${renewalId}/reject`, token: s.managerToken, body: { reason: 'x' } })).status,
    ).toBe(400);
    const rejected = await api(app, {
      method: 'POST',
      url: `/admin/insurance-renewals/${renewalId}/reject`,
      token: s.managerToken,
      body: { reason: 'The policy is for a different car' },
    });
    expect(rejected.status).toBe(200);
    expect((await carState(s.car.id))?.status).toBe('paused');
    expect(await notes(s.owner.id, 'Your insurance renewal was not accepted')).toBe(1);

    const status = await api(app, { method: 'GET', url: `/cars/${s.car.id}/insurance`, token: s.ownerToken });
    expect(status.body.pending).toBeNull();
    expect(status.body.lastRejected.reason).toBe('The policy is for a different car');

    expect((await upload(s.ownerToken, s.car.id, day(300))).statusCode).toBe(201);
    const again = await api(app, { method: 'GET', url: `/cars/${s.car.id}/insurance`, token: s.ownerToken });
    expect(again.body.lastRejected).toBeNull();
  });

  it('keeps the rules: dates, files, who may upload, and who may review', async () => {
    const s = await setup(10);
    expect((await upload(s.ownerToken, s.car.id, day(-1))).statusCode).toBe(400);
    expect((await upload(s.ownerToken, s.car.id, day(5))).statusCode).toBe(400);
    const notAPolicy = await upload(s.ownerToken, s.car.id, day(200), multipart(Buffer.from('just some text'), 'policy.txt', 'text/plain'));
    expect(notAPolicy.statusCode).toBeGreaterThanOrEqual(400);
    expect(notAPolicy.statusCode).toBeLessThan(500);
    expect((await upload(s.renterToken, s.car.id, day(200))).statusCode).toBe(404);

    const draft = await pool.query(`UPDATE cars SET status = 'draft' WHERE id = $1`, [s.car.id]);
    expect(draft.rowCount).toBe(1);
    expect((await upload(s.ownerToken, s.car.id, day(200))).statusCode).toBe(409);
    await pool.query(`UPDATE cars SET status = 'live' WHERE id = $1`, [s.car.id]);

    const sent = await upload(s.ownerToken, s.car.id, day(200));
    const renewalId = JSON.parse(sent.body).renewal.id as string;
    expect((await api(app, { method: 'GET', url: '/admin/insurance-renewals', token: s.ownerToken })).status).toBe(403);
    expect((await api(app, { method: 'GET', url: '/admin/insurance-renewals', token: s.renterToken })).status).toBe(403);
    expect((await api(app, { method: 'POST', url: `/admin/insurance-renewals/${renewalId}/approve`, token: s.renterToken })).status).toBe(403);

    // Staff who own the car cannot review it.
    const both = await createUser({ roles: ['owner', 'hub_manager'] });
    const mine = await createLiveCar(both.id, (await createHub()).id);
    await setInsurance(mine.id, 10);
    const mineSent = await upload(tokenFor(app, both.id), mine.id, day(200));
    const mineId = JSON.parse(mineSent.body).renewal.id as string;
    expect((await api(app, { method: 'POST', url: `/admin/insurance-renewals/${mineId}/approve`, token: tokenFor(app, both.id) })).status).toBe(403);
  });

  it('does not warn about a car whose renewal is already waiting', async () => {
    const s = await setup(5);
    expect((await upload(s.ownerToken, s.car.id, day(300))).statusCode).toBe(201);
    expect(await runInsuranceWatch()).toEqual({ warned: 0, paused: 0 });
  });
});

// File: backend/tests/integration/insurance.test.ts
// END OF FILE