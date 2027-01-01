// Project: Via Nostra
// File: frontend/app/layout.tsx
// Purpose: The frame around every page: page title settings, the styles, the header
//          at the top and the footer (with the blog and legal links) at the bottom.

import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import Header from '@/components/Header';
import './globals.css';
import './cars.css';
import './dashboard.css';
import './footer.css';

export const metadata: Metadata = {
  title: {
    default: 'Via Nostra - Rent and share cars you can trust',
    template: '%s | Via Nostra',
  },
  description:
    'A verified car-rental marketplace: cars are checked at a hub and payments are held safely until you confirm the car was received.',
};

const FOOTER: Array<{ title: string; links: Array<[string, string]> }> = [
  {
    title: 'Drive',
    links: [
      ['/rent', 'Cities'],
      ['/how-it-works', 'How it works'],
      ['/earn', 'Earn with your car'],
      ['/blog', 'Blog'],
    ],
  },
  {
    title: 'Support',
    links: [
      ['/help', 'Help'],
      ['/safety', 'Safety'],
    ],
  },
  {
    title: 'Legal',
    links: [
      ['/legal/terms', 'Terms'],
      ['/legal/rules', 'Rental rules'],
      ['/legal/privacy', 'Privacy'],
    ],
  },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Header />
        <main>{children}</main>
        <footer className="site-footer">
          <div className="container footer-grid">
            <div>
              <strong className="footer-brand">Via Nostra</strong>
              <p>Our road. Verified people, inspected cars.</p>
              <span>&copy; {new Date().getFullYear()} Via Nostra.</span>
            </div>
            {FOOTER.map((group) => (
              <nav key={group.title} aria-label={group.title}>
                <strong>{group.title}</strong>
                {group.links.map(([href, label]) => (
                  <Link key={href} href={href}>
                    {label}
                  </Link>
                ))}
              </nav>
            ))}
          </div>
        </footer>
      </body>
    </html>
  );
}

// File: frontend/app/layout.tsx
// END OF FILE