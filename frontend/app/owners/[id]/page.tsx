// Project: Via Nostra
// File: frontend/app/owners/[id]/page.tsx
// Purpose: The public page of an owner: their name (a company's name, or only the first name of
//          a person), whether they are verified, since when they have been a member, their
//          rating from renters, how many rentals they completed, the latest reviews with the
//          car each was for, and the cars they have that can be rented now. It carries a title
//          and description for link previews and search results. It shows nothing private: no
//          email, no phone, no full name.

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Stars from '@/components/Stars';
import { apiRequest } from '@/lib/api';
import { formatDate, formatMoney } from '@/lib/format';

type Profile = {
  owner: { id: string; displayName: string; accountType: 'individual' | 'company'; memberSince: string; verified: boolean };
  rating: { average: number | null; count: number };
  completedRentals: number;
  reviews: Array<{
    id: string;
    rating: number;
    comment: string | null;
    authorFirstName: string;
    createdAt: string;
    carMake: string;
    carModel: string;
  }>;
  cars: Array<{
    id: string;
    make: string;
    model: string;
    year: number;
    currency: string;
    dailyPriceMinor: number;
    city: string;
    coverPhotoId: string | null;
  }>;
};

function memberSince(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// The title and description shown in search results and when the page's link is shared.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const result = await apiRequest<Profile>(`/owners/${encodeURIComponent(id)}?limit=1`);
  if (!result.ok) {
    return { title: 'Owner profile' };
  }
  const { owner, rating, cars, completedRentals } = result.data;
  const title = `${owner.displayName}: cars to rent on Via Nostra`;
  const rated = rating.average !== null ? `Rated ${rating.average} from ${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}. ` : '';
  const description = `${rated}${completedRentals} ${completedRentals === 1 ? 'rental' : 'rentals'} completed, ${cars.length} ${cars.length === 1 ? 'car' : 'cars'} to rent now.`;
  return {
    title,
    description,
    openGraph: { title, description, siteName: 'Via Nostra', type: 'profile' },
  };
}

export default async function OwnerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await apiRequest<Profile>(`/owners/${encodeURIComponent(id)}?limit=20`);
  if (!result.ok) {
    if (result.status === 0) {
      return (
        <div className="container page">
          <div className="alert">{result.error.message}</div>
        </div>
      );
    }
    notFound();
  }
  const { owner, rating, completedRentals, reviews, cars } = result.data;

  return (
    <div className="container page" style={{ maxWidth: 860 }}>
      <p className="hint">
        <Link href="/cars">&larr; All cars</Link>
      </p>
      <div className="section-head">
        <h1 style={{ marginBottom: 4 }}>{owner.displayName}</h1>
        <div>
          <span className="badge">{owner.accountType === 'company' ? 'Company' : 'Owner'}</span>{' '}
          {owner.verified ? <span className="badge badge-ok">Verified</span> : null}
        </div>
      </div>
      <p className="hint">On Via Nostra since {memberSince(owner.memberSince)}</p>

      <div className="stats">
        <div className="stat">
          <div className="value">
            {rating.average !== null ? (
              <>
                <Stars value={rating.average} /> {rating.average}
              </>
            ) : (
              '-'
            )}
          </div>
          <div className="label">
            {rating.count > 0 ? `From ${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}` : 'No reviews yet'}
          </div>
        </div>
        <div className="stat">
          <div className="value">{completedRentals}</div>
          <div className="label">{completedRentals === 1 ? 'Rental completed' : 'Rentals completed'}</div>
        </div>
        <div className="stat">
          <div className="value">{cars.length}</div>
          <div className="label">{cars.length === 1 ? 'Car to rent now' : 'Cars to rent now'}</div>
        </div>
      </div>

      <h2>Cars</h2>
      {cars.length === 0 ? (
        <p className="hint">This owner has no cars available right now.</p>
      ) : (
        <div className="row-list">
          {cars.map((car) => (
            <Link key={car.id} href={`/cars/${car.id}`} className="row-card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                {car.coverPhotoId ? (
                  <img className="thumb" src={`/photos/${car.id}/${car.coverPhotoId}`} alt="" />
                ) : (
                  <span className="thumb" />
                )}
                <div>
                  <strong>
                    {car.year} {car.make} {car.model}
                  </strong>
                  <p>{car.city}</p>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong>{formatMoney(car.dailyPriceMinor, car.currency)}</strong>
                <p className="hint">per day</p>
              </div>
            </Link>
          ))}
        </div>
      )}

      <h2 style={{ marginTop: 32 }}>What renters say</h2>
      {reviews.length === 0 ? (
        <p className="hint">No reviews yet. Renters can review an owner after returning a car.</p>
      ) : (
        <div className="row-list">
          {reviews.map((review) => (
            <div className="row-card" key={review.id} style={{ alignItems: 'flex-start' }}>
              <div>
                <Stars value={review.rating} /> <strong>{review.authorFirstName}</strong>
                <span className="hint">
                  {' '}
                  &middot; {review.carMake} {review.carModel}
                </span>
                {review.comment ? <p style={{ marginTop: 6, color: 'var(--text)' }}>{review.comment}</p> : null}
              </div>
              <p>{formatDate(review.createdAt)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/owners/[id]/page.tsx
// END OF FILE