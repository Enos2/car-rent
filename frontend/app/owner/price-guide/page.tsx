// Project: Via Nostra
// File: frontend/app/owner/price-guide/page.tsx
// Purpose: The owner's price guide: type a make and model (and a city) and see what similar
//          cars on Via Nostra charge per day (the cheapest, the typical and the dearest), how
//          many cars it compared with, and a suggested price. It compares with the same make
//          and model first and widens until at least 3 cars match, and says so.

import type { Metadata } from 'next';
import Link from 'next/link';
import { apiRequest } from '@/lib/api';
import { firstParam, formatMoney } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Price guide' };

type Guide = {
  currency: string;
  scope: string;
  count: number;
  minMinor: number | null;
  medianMinor: number | null;
  maxMinor: number | null;
  suggestedMinor: number | null;
};

const SCOPE_TEXT: Record<string, string> = {
  same_model_city: 'cars of the same make and model in your city',
  same_model: 'cars of the same make and model',
  same_make_city: 'cars of the same make in your city (there were not enough of your model)',
  same_make: 'cars of the same make (there were not enough of your model)',
  same_city: 'cars in your city (there were not enough of your make)',
  all: 'cars on Via Nostra (there were not enough close matches)',
  few: 'the few comparable cars there are',
};

export default async function PriceGuidePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireUser();
  const query = await searchParams;

  if (!user.roles.includes('owner')) {
    return (
      <div className="container page">
        <div className="alert">Only owner accounts have the price guide.</div>
      </div>
    );
  }

  const make = firstParam(query.make).trim();
  const model = firstParam(query.model).trim();
  const city = firstParam(query.city).trim();
  const currency = (firstParam(query.currency).trim() || 'KES').toUpperCase();
  const asked = make.length > 0 && /^[A-Za-z]{3}$/.test(currency);

  const result = asked
    ? await apiRequest<Guide>(
        `/owner/price-guide?make=${encodeURIComponent(make)}&currency=${currency}${model ? `&model=${encodeURIComponent(model)}` : ''}${city ? `&city=${encodeURIComponent(city)}` : ''}`,
        { token },
      )
    : null;

  return (
    <div className="container page" style={{ maxWidth: 780 }}>
      <p className="hint">
        <Link href="/owner">&larr; Your cars</Link>
      </p>
      <h1>Price guide</h1>
      <p className="section-intro">
        See what similar cars charge per day on Via Nostra before you set your own price. It uses the cars that
        can be rented right now.
      </p>

      <form method="get" className="form-panel">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="make">Make</label>
            <input id="make" name="make" type="text" defaultValue={make} placeholder="Toyota" required maxLength={60} />
          </div>
          <div className="field">
            <label htmlFor="model">Model (optional)</label>
            <input id="model" name="model" type="text" defaultValue={model} placeholder="Corolla" maxLength={60} />
          </div>
          <div className="field">
            <label htmlFor="city">City (optional)</label>
            <input id="city" name="city" type="text" defaultValue={city} placeholder="Nairobi" maxLength={100} />
          </div>
          <div className="field">
            <label htmlFor="currency">Currency</label>
            <input id="currency" name="currency" type="text" defaultValue={currency} minLength={3} maxLength={3} required />
          </div>
        </div>
        <button type="submit" className="btn btn-primary">
          Show me the prices
        </button>
      </form>

      {result && !result.ok ? <div className="alert">{result.error.message}</div> : null}

      {result && result.ok ? (
        result.data.scope === 'none' ? (
          <div className="callout">
            There are no live cars priced in {result.data.currency} to compare with yet. Set a price you think is fair,
            and check back as more cars join.
          </div>
        ) : (
          <>
            <div className="stats">
              <div className="stat">
                <div className="value">{result.data.minMinor !== null ? formatMoney(result.data.minMinor, result.data.currency) : '-'}</div>
                <div className="label">Cheapest per day</div>
              </div>
              <div className="stat">
                <div className="value">{result.data.medianMinor !== null ? formatMoney(result.data.medianMinor, result.data.currency) : '-'}</div>
                <div className="label">Typical per day</div>
              </div>
              <div className="stat">
                <div className="value">{result.data.maxMinor !== null ? formatMoney(result.data.maxMinor, result.data.currency) : '-'}</div>
                <div className="label">Dearest per day</div>
              </div>
            </div>
            <p>
              Compared with <strong>{result.data.count}</strong> {SCOPE_TEXT[result.data.scope] ?? 'similar cars'}.
              {result.data.suggestedMinor !== null ? (
                <>
                  {' '}
                  A typical price to start with is <strong>{formatMoney(result.data.suggestedMinor, result.data.currency)}</strong>{' '}
                  per day.
                </>
              ) : null}
            </p>
            {result.data.scope === 'few' ? (
              <p className="hint">With so few cars to compare, treat these numbers as a rough idea only.</p>
            ) : null}
            <p className="hint">
              A newer or cleaner car, or one with a better hub, can ask for more. A car that stays empty may need a lower
              price. Check <Link href="/owner/insights">your insights</Link> to see how busy your cars are.
            </p>
          </>
        )
      ) : null}
    </div>
  );
}

// File: frontend/app/owner/price-guide/page.tsx
// END OF FILE