// Project: Via Nostra
// File: frontend/app/help/page.tsx
// Purpose: Common questions and a form to contact support, open to everyone.

import type { Metadata } from 'next';
import Link from 'next/link';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { getCurrentUser } from '@/lib/session';
import { sendSupportMessageAction } from './actions';
import '../info.css';

export const metadata: Metadata = { title: 'Help and contact' };

const QUESTIONS = [
  {
    question: 'When is my money released to the owner?',
    answer: 'Payments are held safely and released after you confirm that you received the car.',
  },
  {
    question: 'Can I get a refund if I cancel?',
    answer:
      'You get everything back if you cancel early enough (48 hours), or if the owner or our staff cancel. The rental rules explain the other cases.',
  },
  {
    question: 'Who can offer a car?',
    answer: 'Verified individuals and companies. Each car is checked at a hub before it goes live.',
  },
  {
    question: 'I have a problem with a booking. What should I do?',
    answer: 'Log in, open the booking and report the problem there, so that we see all its details.',
  },
];

export default async function HelpPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { notice, error } = await searchParams;
  const user = await getCurrentUser();

  return (
    <>
      <section className="banner">
        <div className="container">
          <h1>Help and contact</h1>
          <p>Find a quick answer, or write to us and we will reply by email.</p>
        </div>
      </section>
      <div className="container columns">
        <div>
          <h2>Common questions</h2>
          {QUESTIONS.map((item) => (
            <details key={item.question}>
              <summary>{item.question}</summary>
              <p>{item.answer}</p>
            </details>
          ))}
          <p className="hint">
            Read the <Link href="/legal/rules">rental rules</Link>.
          </p>
        </div>
        <div>
          <Flash notice={notice} error={error} />
          <form action={sendSupportMessageAction} className="form-panel">
            <h2>Send us a message</h2>
            {user ? (
              <p className="hint">
                <Link href="/account/support">See your earlier messages and our answers</Link>
              </p>
            ) : null}
            <Field label="Your name" name="name" defaultValue={user?.fullName} required minLength={2} maxLength={100} autoComplete="name" />
            <Field label="Your email" name="email" type="email" defaultValue={user?.email} required maxLength={200} autoComplete="email" />
            <Field label="Subject" name="subject" required minLength={3} maxLength={150} />
            <Field label="Message" name="message" rows={6} required maxLength={3000} hint="At least 10 characters." />
            <button type="submit" className="btn">
              Send message
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

// File: frontend/app/help/page.tsx
// END OF FILE