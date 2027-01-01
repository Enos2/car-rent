// Project: Via Nostra
// File: frontend/app/how-it-works/page.tsx
// Purpose: Explains in plain steps how to rent a car and how to offer one.

import type { Metadata } from 'next';
import Link from 'next/link';
import '../info.css';

export const metadata: Metadata = { title: 'How it works' };

const RENT = [
  'Create an account, confirm your email and verify your identity.',
  'Choose a car and your dates, then pay. We hold the money safely.',
  'Collect the car at its hub, where our staff record its condition.',
  'Confirm that you received the car. Only then is the owner\u2019s share released.',
  'Return the car to the hub. Your deposit comes back, less anything owed for damage or lateness.',
];

const OFFER = [
  'Create an account, confirm your email and verify your identity.',
  'Add your car with its logbook, registration, insurance and at least 3 photos.',
  'We check your documents.',
  'Bring the car to the hub you chose. Once it passes inspection, it goes live.',
  'Get your share of each rental, after our commission.',
];

function Steps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div>
      <h2>{title}</h2>
      <ol className="stops">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}

export default function HowItWorksPage() {
  return (
    <>
      <section className="banner">
        <div className="container">
          <h1>How it works</h1>
          <p>Five stops, whether you are renting a car or offering yours.</p>
        </div>
      </section>
      <div className="container columns">
        <div>
          <Steps title="Renting a car" steps={RENT} />
          <Link href="/cars" className="btn btn-primary">
            Browse cars
          </Link>
        </div>
        <div>
          <Steps title="Offering your car" steps={OFFER} />
          <Link href="/register" className="btn btn-ghost">
            Create an account
          </Link>
        </div>
      </div>
    </>
  );
}

// File: frontend/app/how-it-works/page.tsx
// END OF FILE