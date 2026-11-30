// Project: Via Nostra
// File: backend/src/mail/mailer.ts
// Purpose: Sends emails. With MAIL_DRIVER=console (the default) an email is printed in
//          the terminal instead of being sent, so development needs no email account.
//          With MAIL_DRIVER=smtp it is sent through any SMTP server. A failed email
//          never stops the action that caused it. While tests run, emails are kept in
//          memory so the tests can read them.

import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { config } from '../config.js';

export type Email = { to: string; subject: string; text: string };

const outbox: Email[] = [];

export function getOutbox(): readonly Email[] {
  return outbox;
}

export function clearOutbox(): void {
  outbox.length = 0;
}

let transport: Transporter | undefined;

function smtp(): Transporter {
  transport ??= nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPassword } : undefined,
  });
  return transport;
}

export async function sendEmail(email: Email): Promise<void> {
  try {
    if (config.mailDriver === 'smtp') {
      await smtp().sendMail({
        from: config.mailFrom,
        to: email.to,
        subject: email.subject,
        text: email.text,
      });
      return;
    }
    if (config.nodeEnv === 'test') {
      outbox.push(email);
      if (outbox.length > 100) {
        outbox.shift();
      }
      return;
    }
    console.log(
      `\n--- Email (printed, not sent: MAIL_DRIVER=console) ---\nTo: ${email.to}\nSubject: ${email.subject}\n\n${email.text}\n---\n`,
    );
  } catch (error) {
    console.error('Could not send an email:', error instanceof Error ? error.message : error);
  }
}

// File: backend/src/mail/mailer.ts
// END OF FILE