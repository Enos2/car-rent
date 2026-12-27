// Project: Via Nostra
// File: frontend/app/admin/layout.tsx
// Purpose: The frame of the staff console: only logged-in staff can enter. It shows
//          the menu with only the sections the person's rank allows, and how many support
//          messages are waiting.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { apiRequest } from '@/lib/api';
import { requireStaff } from '@/lib/session';
import './admin.css';
import './ops.css';

const LINKS = [
  { href: '/admin', label: 'Overview', permission: null },
  { href: '/admin/today', label: 'Today', permission: 'bookings.read' },
  { href: '/admin/stuck', label: 'Stuck work', permission: null },
  { href: '/admin/verifications', label: 'Verifications', permission: 'verification.review' },
  { href: '/admin/cars', label: 'Cars', permission: 'cars.review' },
  { href: '/admin/insurance', label: 'Insurance renewals', permission: 'cars.review' },
  { href: '/admin/bookings', label: 'Bookings', permission: 'bookings.read' },
  { href: '/admin/overdue', label: 'Overdue returns', permission: 'bookings.read' },
  { href: '/admin/support', label: 'Support messages', permission: 'support.handle' },
  { href: '/admin/disputes', label: 'Disputes', permission: 'support.handle' },
  { href: '/admin/payouts', label: 'Payouts', permission: 'finance.read' },
  { href: '/admin/refunds', label: 'Refunds to send', permission: 'finance.read' },
  { href: '/admin/promo-codes', label: 'Discount codes', permission: 'finance.read' },
  { href: '/admin/finance', label: 'Finance', permission: 'finance.read' },
  { href: '/admin/analytics', label: 'Analytics', permission: 'bookings.read' },
  { href: '/admin/reports', label: 'Reports', permission: 'reports.review' },
  { href: '/admin/promotions', label: 'Promotions', permission: 'content.manage' },
  { href: '/admin/posts', label: 'Blog', permission: 'content.manage' },
  { href: '/admin/users', label: 'Users', permission: 'users.read' },
  { href: '/admin/mfa-requests', label: '2FA resets', permission: 'staff.manage' },
  { href: '/admin/hubs', label: 'Hubs', permission: 'hubs.manage' },
  { href: '/admin/audit', label: 'Audit log', permission: 'audit.read' },
];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { user, token } = await requireStaff();
  const links = LINKS.filter(
    (link) => !link.permission || user.permissions.includes(link.permission),
  );

  // The list returns at most 100, so a full list is shown as "100+".
  let waiting = '';
  if (user.permissions.includes('support.handle')) {
    const open = await apiRequest<{ items: unknown[] }>('/admin/support?limit=100', { token });
    if (open.ok && open.data.items.length > 0) {
      waiting = open.data.items.length === 100 ? ' (100+)' : ` (${open.data.items.length})`;
    }
  }

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Staff console</h1>
        <span className="hint">{user.fullName}</span>
      </div>
      <nav className="subnav">
        {links.map((link) => (
          <Link key={link.href} href={link.href}>
            {link.label}
            {link.href === '/admin/support' ? waiting : ''}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}

// File: frontend/app/admin/layout.tsx
// END OF FILE