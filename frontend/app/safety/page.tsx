// Project: Via Nostra
// File: frontend/app/safety/page.tsx
// Purpose: Safety advice for renters and owners, mainly against scams.

import type { Metadata } from 'next';
import Link from 'next/link';
import '../info.css';

export const metadata: Metadata = { title: 'Safety tips' };

const TIPS = [
  {
    title: 'Pay only through Via Nostra',
    text: 'Never send cash or mobile money straight to an owner or renter. We cannot protect money paid outside the site.',
  },
  {
    title: 'Keep your codes to yourself',
    text: 'Never share your password, your M-Pesa PIN or a login code. Our team will not ask for them.',
  },
  {
    title: 'Collect and return at the hub',
    text: 'Refuse requests to hand a car over somewhere else. The hub records its condition, which protects both sides.',
  },
  {
    title: 'Check the car before you confirm',
    text: 'Look at the damage, fuel and mileage first. Confirm that you received the car only when you have it.',
  },
  {
    title: 'Report problems early',
    text: 'Open the booking and report it there. For anything else, use the Help page. In an emergency, call the police first.',
  },
];

export default function SafetyPage() {
  return (
    <>
      <section className="banner">
        <div className="container">
          <h1>Safety tips</h1>
          <p>Five habits that keep your money, your account and your trip safe.</p>
        </div>
      </section>
      <div className="container page">
        <div className="grid">
          {TIPS.map((tip) => (
            <div key={tip.title} className="form-panel">
              <h2>{tip.title}</h2>
              <p>{tip.text}</p>
            </div>
          ))}
        </div>
        <Link href="/help" className="btn btn-primary">
          Contact support
        </Link>
      </div>
    </>
  );
}

// File: frontend/app/safety/page.tsx
// END OF FILE