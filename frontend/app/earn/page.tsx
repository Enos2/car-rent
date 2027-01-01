// Project: Via Nostra
// File: frontend/app/earn/page.tsx
// Purpose: An estimate of what an owner could earn from one car in a month. The
//          commission rates must match COMMISSION_BPS_INDIVIDUAL and
//          COMMISSION_BPS_COMPANY in the backend settings.

import type { Metadata } from 'next';
import Link from 'next/link';
import Field from '@/components/Field';
import '../info.css';

export const metadata: Metadata = { title: 'Earn with your car' };

const COMMISSION_PERCENT = { individual: 20, company: 15 };

function wholeNumber(value: string | undefined, fallback: number, max: number): number {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number > 0 ? Math.min(number, max) : fallback;
}

function shillings(amount: number): string {
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`;
}

export default async function EarnPage({
  searchParams,
}: {
  searchParams: Promise<{ price?: string; days?: string; type?: string }>;
}) {
  const query = await searchParams;
  const price = wholeNumber(query.price, 4000, 1_000_000);
  const days = wholeNumber(query.days, 10, 30);
  const type = query.type === 'company' ? 'company' : 'individual';
  const total = price * days;
  const commission = (total * COMMISSION_PERCENT[type]) / 100;

  return (
    <>
      <section className="banner">
        <div className="container">
          <h1>Earn with your car</h1>
          <p>Try your own price and see what a month could bring.</p>
        </div>
      </section>
      <div className="container columns">
        <form method="get" className="form-panel">
          <Field label="Price per day (KES)" name="price" type="number" min={1} max={1000000} defaultValue={price} required />
          <Field label="Days rented in a month" name="days" type="number" min={1} max={30} defaultValue={days} required />
          <Field
            label="You are"
            name="type"
            defaultValue={type}
            options={[
              { value: 'individual', label: 'An individual' },
              { value: 'company', label: 'A company' },
            ]}
          />
          <button type="submit" className="btn">
            Calculate
          </button>
        </form>

        <div>
          <h2>You would receive about</h2>
          <p className="plate-big">{shillings(total - commission)}</p>
          <p>
            Rentals: {shillings(total)}. Our commission ({COMMISSION_PERCENT[type]}%): {shillings(commission)}.
          </p>
          <p className="hint">
            This is an estimate, not a promise. It leaves out your own costs, such as insurance, servicing and tax.
          </p>
          <div className="actions">
            <Link href="/owner/cars/new" className="btn btn-primary">
              Add your car
            </Link>
            <Link href="/how-it-works" className="btn btn-ghost">
              How it works
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}

// File: frontend/app/earn/page.tsx
// END OF FILE