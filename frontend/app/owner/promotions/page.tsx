// Project: Via Nostra
// File: frontend/app/owner/promotions/page.tsx
// Purpose: Where an owner promotes a live car in the home feed: a form for the
//          headline and message, and the list of their promotions with their status.
//          Owners can have three active promotions at a time.

import type { Metadata } from 'next';
import Link from 'next/link';
import {
  createPromotionAction,
  removePromotionAction,
} from '@/app/owner/promotion-actions';
import Field from '@/components/Field';
import Flash from '@/components/Flash';
import { apiRequest } from '@/lib/api';
import { PROMOTION_LABELS } from '@/lib/feed';
import type { OwnerPromotion } from '@/lib/feed';
import { firstParam, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { requireUser } from '@/lib/session';
import type { OwnerCarItem } from '@/lib/types';

export const metadata: Metadata = { title: 'Promotions' };

export default async function OwnerPromotionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireUser();
  const query = await searchParams;

  if (!user.roles.includes('owner')) {
    return (
      <div className="container page">
        <div className="alert">Only owner accounts can promote cars.</div>
      </div>
    );
  }

  const [promotions, cars] = await Promise.all([
    apiRequest<{ items: OwnerPromotion[] }>('/promotions/mine', { token }),
    apiRequest<{ items: OwnerCarItem[] }>('/cars/mine', { token }),
  ]);
  const items = promotions.ok ? promotions.data.items : [];
  const liveCars = cars.ok ? cars.data.items.filter((car) => car.status === 'live') : [];
  const activeCount = items.filter((item) => item.effectiveStatus === 'active').length;

  return (
    <div className="container page">
      <div className="section-head">
        <h1>Promotions</h1>
      </div>
      <div className="subnav">
        <Link href="/owner">Cars</Link>
        <Link href="/owner/bookings">Bookings</Link>
        <Link href="/owner/payouts">Payouts</Link>
        <Link href="/owner/promotions" className="active">
          Promotions
        </Link>
      </div>

      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />

      <p className="section-intro">
        Promote a live car in the home feed to get more bookings. You can have 3 active promotions,
        one per car. Be honest: our team can remove misleading promotions.
      </p>

      {liveCars.length === 0 ? (
        <div className="callout">
          You need a live car to promote. A car goes live after its documents are approved and it
          passes the hub inspection. <Link href="/owner">Go to your cars</Link>
        </div>
      ) : (
        <form action={createPromotionAction} className="form-panel">
          <h2>Promote a car</h2>
          <div className="form-grid">
            <Field
              label="Which car?"
              name="carId"
              defaultValue={liveCars[0]?.id}
              options={liveCars.map((car) => ({
                value: car.id,
                label: `${car.year} ${car.make} ${car.model} (${car.plateNumber})`,
              }))}
            />
            <Field
              label="For how long?"
              name="days"
              defaultValue="7"
              options={[
                { value: '3', label: '3 days' },
                { value: '7', label: '7 days' },
                { value: '14', label: '14 days' },
                { value: '30', label: '30 days' },
              ]}
            />
            <div className="wide">
              <Field
                label="Headline"
                name="headline"
                required
                minLength={5}
                maxLength={100}
                placeholder="Weekend getaway, ready to go"
              />
            </div>
            <div className="wide">
              <Field
                label="Message (optional)"
                name="body"
                rows={3}
                maxLength={500}
                hint="Tell renters why this car is a good choice. Plain text only."
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={activeCount >= 3}>
            Promote
          </button>
          {activeCount >= 3 ? <p className="hint">You have 3 active promotions. End one first.</p> : null}
        </form>
      )}

      <h2>Your promotions</h2>
      {!promotions.ok ? (
        <div className="alert">{promotions.error.message}</div>
      ) : items.length === 0 ? (
        <div className="empty">
          <p>You have not promoted a car yet.</p>
        </div>
      ) : (
        <div className="row-list">
          {items.map((promotion) => {
            const label = PROMOTION_LABELS[promotion.effectiveStatus];
            return (
              <div className="row-card" key={promotion.id}>
                <div>
                  <strong>{promotion.headline}</strong>
                  <p>
                    {promotion.carMake} {promotion.carModel} &middot; ends{' '}
                    {formatDateTime(promotion.expiresAt)}
                  </p>
                  {promotion.hiddenReason ? (
                    <p className="field-error">Removed by our team: {promotion.hiddenReason}</p>
                  ) : null}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className={label.badge}>{label.label}</span>
                  {promotion.effectiveStatus === 'active' ? (
                    <form action={removePromotionAction} style={{ marginTop: 8 }}>
                      <input type="hidden" name="id" value={promotion.id} />
                      <button type="submit" className="btn btn-ghost btn-small">
                        End promotion
                      </button>
                    </form>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// File: frontend/app/owner/promotions/page.tsx
// END OF FILE