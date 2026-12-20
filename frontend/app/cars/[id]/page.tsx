// Project: Via Nostra
// File: frontend/app/cars/[id]/page.tsx
// Purpose: One car's page: photos, facts, description, the hub where it is collected (a link to
//          the hub's address and directions), the owner (their name and rating, with a link to
//          their profile), the dates it is already booked (with a way to ask to be told if some
//          dates free up), the reviews and rating, a Save button for logged-in people, a Share on
//          WhatsApp button, a report link, any weekend price and long-rental discounts the owner
//          offers, and the booking box with an availability calendar. It carries a title, price
//          and photo for link previews, so a shared link shows the car. When the visitor came
//          from a search by dates, it says whether the car is free on those dates and fills them
//          in. Visitors who are not logged in are asked to log in or sign up to book.

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createAlertAction } from '@/app/alert-actions';
import { toggleFavouriteAction } from '@/app/favourite-actions';
import BookingForm from '@/components/BookingForm';
import Flash from '@/components/Flash';
import ReportForm from '@/components/ReportForm';
import Stars from '@/components/Stars';
import { apiRequest } from '@/lib/api';
import { daysBetween, firstParam, formatDate, formatMoney, todayIso } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { whatsappShareUrl } from '@/lib/phone';
import { weekendDailyMinor } from '@/lib/pricing';
import { DATE_PATTERN } from '@/lib/search';
import { getToken } from '@/lib/session';
import type { CarReviewsResponse } from '@/lib/trust';
import type { AvailabilityResponse, CarDetailResponse } from '@/lib/types';

type OwnerSummary = {
  owner: { id: string; displayName: string; accountType: 'individual' | 'company'; verified: boolean };
  rating: { average: number | null; count: number };
  completedRentals: number;
};

// The address this site is being opened on, so shared links and previews point to the right place.
async function siteOrigin(): Promise<string> {
  const list = await headers();
  const host = list.get('x-forwarded-host') ?? list.get('host') ?? 'localhost:3000';
  const local = host.startsWith('localhost') || host.startsWith('127.');
  const proto = list.get('x-forwarded-proto') ?? (local ? 'http' : 'https');
  return `${proto}://${host}`;
}

// The title, price and photo that WhatsApp and other apps show when this page's link is shared.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const result = await apiRequest<CarDetailResponse>(`/cars/${encodeURIComponent(id)}`);
  if (!result.ok) {
    return { title: 'Car' };
  }
  const { car, photos } = result.data;
  const origin = await siteOrigin();
  const title = `${car.year} ${car.make} ${car.model} in ${car.hub.city}`;
  const description = `${formatMoney(car.dailyPriceMinor, car.currency)} a day, with a refundable deposit. Pick up at ${car.hub.name}. Rent it on Via Nostra.`;
  const image = photos[0] ? `${origin}/photos/${car.id}/${photos[0].id}` : undefined;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${origin}/cars/${car.id}`,
      siteName: 'Via Nostra',
      type: 'website',
      ...(image ? { images: [{ url: image }] } : {}),
    },
    twitter: {
      card: image ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(image ? { images: [image] } : {}),
    },
  };
}

export default async function CarPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const encoded = encodeURIComponent(id);
  const token = await getToken();
  const [carResult, availability, reviews, saved, tiersResult, weekendResult, ownerResult] = await Promise.all([
    apiRequest<CarDetailResponse>(`/cars/${encoded}`),
    apiRequest<AvailabilityResponse>(`/cars/${encoded}/availability`),
    apiRequest<CarReviewsResponse>(`/cars/${encoded}/reviews?limit=10`),
    token ? apiRequest<{ favourited: boolean }>(`/cars/${encoded}/favourite`, { token }) : Promise.resolve(null),
    apiRequest<{ weeklyPercent: number; monthlyPercent: number }>(`/cars/${encoded}/long-stay`),
    apiRequest<{ weekendPercent: number }>(`/cars/${encoded}/weekend`),
    apiRequest<OwnerSummary>(`/cars/${encoded}/owner`),
  ]);

  if (!carResult.ok) {
    if (carResult.status === 0) {
      return (
        <div className="container page">
          <div className="alert">{carResult.error.message}</div>
        </div>
      );
    }
    notFound();
  }

  const { car, photos } = carResult.data;
  const title = `${car.year} ${car.make} ${car.model}`;
  const blocked = availability.ok ? availability.data.blocked : [];
  const [mainPhoto, ...otherPhotos] = photos;
  const summary = reviews.ok ? reviews.data.summary : { average: null, count: 0 };
  const reviewItems = reviews.ok ? reviews.data.items : [];
  const isSaved = saved !== null && saved.ok ? saved.data.favourited : false;
  const tiers = tiersResult.ok ? tiersResult.data : { weeklyPercent: 0, monthlyPercent: 0 };
  const weekendPercent = weekendResult.ok ? weekendResult.data.weekendPercent : 0;
  const ownerInfo = ownerResult.ok ? ownerResult.data : null;

  // What a person sends on WhatsApp to share this car.
  const origin = await siteOrigin();
  const shareText = `${title}: ${formatMoney(car.dailyPriceMinor, car.currency)} a day, pick up in ${car.hub.city}. ${origin}/cars/${car.id}`;

  // The dates the visitor searched for, if they came from a search by dates.
  const startParam = firstParam(query.start);
  const endParam = firstParam(query.end);
  const hasPeriod =
    DATE_PATTERN.test(startParam) && DATE_PATTERN.test(endParam) && endParam > startParam;
  const periodDays = hasPeriod ? daysBetween(startParam, endParam) : 0;
  const clashes =
    hasPeriod && blocked.some((range) => range.startDate < endParam && startParam < range.endDate);
  const lengthFits = periodDays >= car.minRentalDays && periodDays <= car.maxRentalDays;

  return (
    <div className="container page">
      <p className="hint">
        <Link href="/cars">&larr; All cars</Link>
      </p>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <div className="detail-layout">
        <div>
          <div className="gallery-main">
            {mainPhoto ? (
              <img src={`/photos/${car.id}/${mainPhoto.id}`} alt={title} />
            ) : (
              <span>No photos yet</span>
            )}
          </div>
          {otherPhotos.length > 0 ? (
            <div className="gallery-thumbs">
              {otherPhotos.map((photo) => (
                <div key={photo.id}>
                  <img src={`/photos/${car.id}/${photo.id}`} alt={`${title}, photo ${photo.position + 1}`} loading="lazy" />
                </div>
              ))}
            </div>
          ) : null}

          <div className="section-head">
            <h1 style={{ marginBottom: 4 }}>{title}</h1>
            <div className="actions">
              <a href={whatsappShareUrl(shareText)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-small">
                Share on WhatsApp
              </a>
              {token ? (
                <form action={toggleFavouriteAction}>
                  <input type="hidden" name="carId" value={car.id} />
                  <input type="hidden" name="save" value={isSaved ? 'no' : 'yes'} />
                  <button type="submit" className="btn btn-ghost btn-small">
                    {isSaved ? '♥ Saved' : '♡ Save this car'}
                  </button>
                </form>
              ) : null}
            </div>
          </div>
          <p className="hint">
            Pick up and return at{' '}
            <Link href={`/hubs#${car.hub.id}`}>
              {car.hub.name}, {car.hub.city}
            </Link>{' '}
            (address and directions)
            {summary.average !== null ? (
              <>
                {' '}
                &middot; <Stars value={summary.average} /> {summary.average} ({summary.count}{' '}
                {summary.count === 1 ? 'review' : 'reviews'})
              </>
            ) : null}
          </p>
          <div className="facts">
            <span className="badge">{car.seats} seats</span>
            <span className="badge">{car.transmission}</span>
            <span className="badge">{car.fuelType}</span>
            {car.color ? <span className="badge">{car.color}</span> : null}
            {ownerInfo ? null : (
              <span className="badge badge-ok">
                {car.owner.accountType === 'company' ? 'Company' : 'Owner'}: {car.owner.displayName}
              </span>
            )}
          </div>

          {ownerInfo ? (
            <p style={{ marginTop: 12 }}>
              {ownerInfo.owner.accountType === 'company' ? 'Company' : 'Owner'}:{' '}
              <Link href={`/owners/${ownerInfo.owner.id}`}>
                <strong>{ownerInfo.owner.displayName}</strong>
              </Link>
              {ownerInfo.owner.verified ? <span className="badge badge-ok" style={{ marginLeft: 6 }}>Verified</span> : null}
              <span className="hint">
                {ownerInfo.rating.average !== null ? (
                  <>
                    {' '}
                    &middot; <Stars value={ownerInfo.rating.average} /> {ownerInfo.rating.average} ({ownerInfo.rating.count}{' '}
                    {ownerInfo.rating.count === 1 ? 'review' : 'reviews'})
                  </>
                ) : (
                  ' · No reviews yet'
                )}{' '}
                &middot; {ownerInfo.completedRentals} {ownerInfo.completedRentals === 1 ? 'rental' : 'rentals'} completed &middot;{' '}
                <Link href={`/owners/${ownerInfo.owner.id}`}>View profile</Link>
              </span>
            </p>
          ) : null}

          {car.description ? <p>{car.description}</p> : null}

          <h2 style={{ marginTop: 32 }}>Reviews</h2>
          {reviewItems.length === 0 ? (
            <p className="hint">No reviews yet. Renters can review a car after returning it.</p>
          ) : (
            <div className="row-list">
              {reviewItems.map((review) => (
                <div className="row-card" key={review.id} style={{ alignItems: 'flex-start' }}>
                  <div>
                    <Stars value={review.rating} /> <strong>{review.authorFirstName}</strong>
                    {review.comment ? <p style={{ marginTop: 6, color: 'var(--text)' }}>{review.comment}</p> : null}
                  </div>
                  <p>{formatDate(review.createdAt)}</p>
                </div>
              ))}
            </div>
          )}

          {token ? (
            <ReportForm targetType="car" targetId={car.id} back={`/cars/${car.id}`} label="Report this car" />
          ) : null}
        </div>

        <aside className="booking-box">
          <h2>
            {formatMoney(car.dailyPriceMinor, car.currency)} <small>/ day</small>
          </h2>
          <p className="hint">
            Refundable deposit {formatMoney(car.depositMinor, car.currency)}
          </p>
          {weekendPercent !== 0 ? (
            <p className="hint">
              Saturdays and Sundays are {formatMoney(weekendDailyMinor(car.dailyPriceMinor, weekendPercent), car.currency)} a day
              ({weekendPercent > 0 ? `${weekendPercent}% more` : `${-weekendPercent}% less`}).
            </p>
          ) : null}
          {tiers.weeklyPercent > 0 || tiers.monthlyPercent > 0 ? (
            <p className="notice">
              {tiers.weeklyPercent > 0 ? `Save ${tiers.weeklyPercent}% when you rent for 7 days or more. ` : ''}
              {tiers.monthlyPercent > tiers.weeklyPercent ? `Save ${tiers.monthlyPercent}% for 28 days or more.` : ''}
            </p>
          ) : null}

          {hasPeriod && clashes ? (
            <div className="alert">
              This car is not free from {formatDate(startParam)} to {formatDate(endParam)}. Choose other
              dates below, or ask to be told if these dates free up.
            </div>
          ) : null}
          {hasPeriod && !clashes && lengthFits ? (
            <div className="notice">
              Free from {formatDate(startParam)} to {formatDate(endParam)}.
            </div>
          ) : null}
          {hasPeriod && !clashes && !lengthFits ? (
            <div className="callout">
              This car can be rented for {car.minRentalDays} to {car.maxRentalDays} days, so your dates
              need changing.
            </div>
          ) : null}

          {token ? (
            <BookingForm
              carId={car.id}
              currency={car.currency}
              dailyPriceMinor={car.dailyPriceMinor}
              depositMinor={car.depositMinor}
              minDays={car.minRentalDays}
              maxDays={car.maxRentalDays}
              today={todayIso()}
              blocked={blocked}
              weeklyPercent={tiers.weeklyPercent}
              monthlyPercent={tiers.monthlyPercent}
              weekendPercent={weekendPercent}
              initialStart={hasPeriod ? startParam : undefined}
              initialEnd={hasPeriod ? endParam : undefined}
            />
          ) : (
            <div>
              <p>Log in or create an account to book this car.</p>
              <div className="actions">
                <Link href="/login" className="btn btn-primary">
                  Log in
                </Link>
                <Link href="/register" className="btn btn-ghost">
                  Sign up
                </Link>
              </div>
            </div>
          )}

          {blocked.length > 0 ? (
            <div>
              <p className="hint" style={{ marginTop: 20 }}>
                Already booked:
              </p>
              <ul className="blocked-list">
                {blocked.map((range) => (
                  <li key={`${range.startDate}-${range.endDate}`}>
                    {formatDate(range.startDate)} to {formatDate(range.endDate)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {token && blocked.length > 0 ? (
            <details className="cancel-box" open={hasPeriod && clashes}>
              <summary>Dates taken? Get told if they free up</summary>
              <form action={createAlertAction}>
                <input type="hidden" name="carId" value={car.id} />
                <div className="field">
                  <label htmlFor="alert-start">From</label>
                  <input id="alert-start" name="startDate" type="date" min={todayIso()} defaultValue={hasPeriod && clashes ? startParam : ''} required />
                </div>
                <div className="field">
                  <label htmlFor="alert-end">Until</label>
                  <input id="alert-end" name="endDate" type="date" min={todayIso()} defaultValue={hasPeriod && clashes ? endParam : ''} required />
                </div>
                <button type="submit" className="btn btn-ghost">
                  Notify me if they free up
                </button>
                <p className="hint">
                  We tell you once, for example when someone cancels. <Link href="/alerts">See my alerts</Link>
                </p>
              </form>
            </details>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

// File: frontend/app/cars/[id]/page.tsx
// END OF FILE