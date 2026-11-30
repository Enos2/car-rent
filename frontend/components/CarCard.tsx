// Project: Via Nostra
// File: frontend/components/CarCard.tsx
// Purpose: One car in a grid: its photo, name, key facts, daily price and owner. After
//          a search by dates it also shows the price for the whole period and passes
//          the dates on to the car's page.

import Link from 'next/link';
import { formatMoney } from '@/lib/format';
import type { SearchPricing } from '@/lib/search';
import type { CarListing } from '@/lib/types';

export default function CarCard({
  car,
  pricing,
  startDate,
  endDate,
}: {
  car: CarListing;
  pricing?: SearchPricing;
  startDate?: string;
  endDate?: string;
}) {
  const title = `${car.year} ${car.make} ${car.model}`;
  const href =
    startDate && endDate
      ? `/cars/${car.id}?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}`
      : `/cars/${car.id}`;

  return (
    <Link href={href} className="car-card">
      <div className="car-photo">
        {car.coverPhotoId ? (
          <img src={`/photos/${car.id}/${car.coverPhotoId}`} alt={title} loading="lazy" />
        ) : (
          <span>No photo yet</span>
        )}
      </div>
      <div className="car-body">
        <h3>{title}</h3>
        <p className="car-meta">
          {car.hub.city} &middot; {car.seats} seats &middot; {car.transmission} &middot;{' '}
          {car.fuelType}
        </p>
        <p className="car-price">
          <strong>{formatMoney(car.dailyPriceMinor, car.currency)}</strong> / day
        </p>
        {pricing ? (
          <p className="car-meta">
            {pricing.days} {pricing.days === 1 ? 'day' : 'days'}:{' '}
            <strong>{formatMoney(pricing.subtotalMinor, car.currency)}</strong> + refundable deposit{' '}
            {formatMoney(pricing.depositMinor, car.currency)}
          </p>
        ) : null}
        <p className="car-owner">
          {car.owner.accountType === 'company' ? 'Company' : 'Owner'}: {car.owner.displayName}
        </p>
      </div>
    </Link>
  );
}

// File: frontend/components/CarCard.tsx
// END OF FILE