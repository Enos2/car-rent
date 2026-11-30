// Project: Via Nostra
// File: backend/src/mail/templates.ts
// Purpose: The text of the emails Via Nostra sends about accounts: confirm your email,
//          reset your password, your password was changed, and your account was
//          deleted.

import { config } from '../config.js';
import type { Email } from './mailer.js';

function link(path: string, token: string): string {
  return `${config.appUrl}${path}?token=${encodeURIComponent(token)}`;
}

export function verifyEmailMessage(to: string, name: string, token: string): Email {
  return {
    to,
    subject: 'Confirm your email address for Via Nostra',
    text: [
      `Hello ${name},`,
      '',
      'Please confirm your email address by opening this link:',
      link('/verify-email', token),
      '',
      'The link works for 3 days and can be used once. If you did not create a Via Nostra account, you can ignore this email.',
      '',
      'Via Nostra',
    ].join('\n'),
  };
}

export function passwordResetMessage(to: string, name: string, token: string): Email {
  return {
    to,
    subject: 'Reset your Via Nostra password',
    text: [
      `Hello ${name},`,
      '',
      'Someone asked to reset the password of your Via Nostra account. To choose a new password, open this link:',
      link('/reset-password', token),
      '',
      'The link works for 1 hour and can be used once. If you did not ask for this, you can ignore this email: your password stays the same.',
      '',
      'Via Nostra',
    ].join('\n'),
  };
}

export function passwordChangedMessage(to: string, name: string): Email {
  return {
    to,
    subject: 'Your Via Nostra password was changed',
    text: [
      `Hello ${name},`,
      '',
      'The password of your Via Nostra account was just changed, and every other device was logged out.',
      '',
      'If this was you, there is nothing to do. If it was not you, reset your password straight away at:',
      `${config.appUrl}/forgot-password`,
      '',
      'Via Nostra',
    ].join('\n'),
  };
}

export function accountDeletedMessage(to: string, name: string): Email {
  return {
    to,
    subject: 'Your Via Nostra account was deleted',
    text: [
      `Hello ${name},`,
      '',
      'Your Via Nostra account was deleted and your personal details and identity documents were erased. We keep the records of past bookings and payments that the law requires, without your name.',
      '',
      'If you did not ask for this, contact us right away.',
      '',
      'Via Nostra',
    ].join('\n'),
  };
}

// File: backend/src/mail/templates.ts
// END OF FILE