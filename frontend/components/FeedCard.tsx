// Project: Via Nostra
// File: frontend/components/FeedCard.tsx
// Purpose: One promotion in the feed: the car's photo, the owner's headline and
//          message, the car's key facts and price, the owner (always verified) and
//          the car's rating. Clicking it opens the car's page.

import Link from 'next/link';
import Stars from '@/components/Stars';
import { formatMoney } from '@/lib/format';
import type { FeedItem } from '@/lib/feed';
import './feed.css';

export default function FeedCard({ item }: { item: FeedItem }) {
  const { car, hub, owner, rating } = item;
  const title = `${car.year} ${car.make} ${car.model}`;

  return (
    <Link href={`/cars/${car.id}`} className="car-card">
      <div className="car-photo">
        {car.coverPhotoId ? (
          <img src={`/photos/${car.id}/${car.coverPhotoId}`} alt={title} loading="lazy" />
        ) : (
          <span>No photo yet</span>
        )}
      </div>
      <div className="car-body">
        <span className="promo-tag">
          Promoted by {owner.accountType === 'company' ? 'a company' : 'an owner'}
        </span>
        <h3 className="feed-headline">{item.headline}</h3>
        {item.body ? <p className="feed-body">{item.body}</p> : null}
        <p className="car-meta">
          {title} &middot; {hub.city} &middot; {car.seats} seats &middot; {car.transmission}
        </p>
        <p className="car-price">
          <strong>{formatMoney(car.dailyPriceMinor, car.currency)}</strong> / day
        </p>
        <p className="car-owner">
          {owner.displayName} <span className="badge badge-ok">Verified</span>
          {rating.average !== null ? (
            <>
              {' '}
              &middot; <Stars value={rating.average} /> {rating.average} ({rating.count})
            </>
          ) : null}
        </p>
      </div>
    </Link>
  );
}

// File: frontend/components/FeedCard.tsx
// END OF FILE