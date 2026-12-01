// Project: Via Nostra
// File: frontend/app/feed/page.tsx
// Purpose: The full feed: promotions from verified owners, ranked by freshness, rating
//          and nearness. A visitor can type a city to see cars near it first.

import type { Metadata } from 'next';
import FeedCard from '@/components/FeedCard';
import Pager from '@/components/Pager';
import { apiRequest } from '@/lib/api';
import type { FeedResponse } from '@/lib/feed';
import { firstParam } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { pageFrom } from '@/lib/paging';

export const metadata: Metadata = { title: 'Feed' };

const FEED_PAGE_SIZE = 12;

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = await searchParams;
  const city = firstParam(query.city);
  const page = pageFrom(firstParam(query.page));

  const api = new URLSearchParams({
    limit: String(FEED_PAGE_SIZE),
    offset: String((page - 1) * FEED_PAGE_SIZE),
  });
  if (city) {
    api.set('city', city);
  }
  const result = await apiRequest<FeedResponse>(`/feed?${api.toString()}`);

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Feed</h1>
        <span className="hint">Offers from verified owners</span>
      </div>

      <form className="filters" method="get" action="/feed">
        <div>
          <label htmlFor="city">Show cars near</label>
          <input id="city" name="city" type="text" defaultValue={city} placeholder="Your city" />
        </div>
        <button type="submit" className="btn btn-primary">
          Show
        </button>
      </form>

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No promotions right now. Check back soon, or browse all cars.</p>
        </div>
      ) : (
        <div className="car-grid">
          {result.data.items.map((item) => (
            <FeedCard key={item.promotionId} item={item} />
          ))}
        </div>
      )}

      {result.ok ? (
        <Pager
          basePath="/feed"
          params={{ city }}
          page={page}
          pageSize={FEED_PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/feed/page.tsx
// END OF FILE