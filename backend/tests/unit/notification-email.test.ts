// Project: Via Nostra
// File: backend/tests/unit/notification-email.test.ts
// Purpose: Tests the notification emails without a database: the list of kinds, that
//          security alerts are locked on, that only links inside the website are added,
//          and that the subject can never contain a line break.

import { describe, expect, it } from 'vitest';
import { notificationMessage } from '../../src/notifications/email.js';
import { EMAIL_KINDS, kindSpec } from '../../src/notifications/kinds.js';

describe('notification kinds', () => {
  it('has unique kinds, and security alerts are locked on', () => {
    const names = EMAIL_KINDS.map((spec) => spec.kind);
    expect(new Set(names).size).toBe(names.length);
    expect(kindSpec('security')?.locked).toBe(true);
    expect(EMAIL_KINDS.filter((spec) => spec.locked).map((spec) => spec.kind)).toEqual(['security']);
  });

  it('knows every kind the notifications use, and nothing else', () => {
    for (const kind of [
      'booking',
      'verification',
      'car',
      'payout',
      'dispute',
      'promotion',
      'review',
      'report',
      'security',
    ]) {
      expect(kindSpec(kind)).toBeDefined();
    }
    expect(kindSpec('made-up')).toBeUndefined();
  });
});

describe('notificationMessage', () => {
  it('addresses the person, adds a full link and the settings link', () => {
    const mail = notificationMessage('a@example.com', 'Amina', { title: 'Hello', body: 'It happened.', link: '/bookings/1' }, false);
    expect(mail.to).toBe('a@example.com');
    expect(mail.subject).toBe('Via Nostra: Hello');
    expect(mail.text).toContain('Hello Amina');
    expect(mail.text).toContain('http://localhost:3000/bookings/1');
    expect(mail.text).toContain('http://localhost:3000/account/emails');
  });

  it('leaves out links that lead anywhere else', () => {
    for (const link of ['https://evil.example/login', '//evil.example', 'javascript:alert(1)']) {
      const mail = notificationMessage('a@example.com', 'A', { title: 'T', body: 'B', link }, false);
      expect(mail.text).not.toContain('evil.example');
      expect(mail.text).not.toContain('javascript:');
    }
    const none = notificationMessage('a@example.com', 'A', { title: 'T', body: 'B' }, false);
    expect(none.text).not.toContain('Open it here');
  });

  it('never lets a title break the subject into several lines', () => {
    const mail = notificationMessage('a@example.com', 'A', { title: 'Line one\r\nBcc: someone@evil.example', body: 'B' }, false);
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it('says a security message is always sent, and does not offer to switch it off', () => {
    const mail = notificationMessage('a@example.com', 'A', { title: 'Password changed', body: 'B' }, true);
    expect(mail.text).toContain('always sent');
    expect(mail.text).not.toContain('/account/emails');
  });
});

// File: backend/tests/unit/notification-email.test.ts
// END OF FILE