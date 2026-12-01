// Project: Via Nostra
// File: frontend/app/admin/promotions/page.tsx
// Purpose: The promotions desk for content staff: every promotion in the feed with its
//          owner and car, a button to hide a misleading one (the owner reads the
//          reason), and a way to restore a hidden one.

import type { Metadata } from 'next';
import Link from 'next/link';
import { hidePromotionAction, showPromotionAction } from '@/app/admin/promotions/actions';
import Flash from '@/components/Flash';
import Pager from '@/components/Pager';
import StatusTabs from '@/components/StatusTabs';
import { apiRequest } from '@/lib/api';
import { PROMOTION_LABELS } from '@/lib/feed';
import type { AdminPromotion } from '@/lib/feed';
import { firstParam, formatDateTime } from '@/lib/format';
import type { SearchParams } from '@/lib/format';
import { PAGE_SIZE, offsetFor, pageFrom } from '@/lib/paging';
import { requireStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'Promotions' };

const TABS = [
  { value: 'active', label: 'Active' },
  { value: 'hidden', label: 'Hidden' },
  { value: 'removed', label: 'Ended or removed' },
];

export default async function AdminPromotionsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { token, user } = await requireStaff('content.manage');
  const query = await searchParams;
  const status = firstParam(query.status) || 'active';
  const page = pageFrom(firstParam(query.page));
  const canOpenCars = user.permissions.includes('cars.review');

  const result = await apiRequest<{ items: AdminPromotion[]; total: number }>(
    `/admin/promotions?status=${encodeURIComponent(status)}&limit=${PAGE_SIZE}&offset=${offsetFor(page)}`,
    { token },
  );

  return (
    <div>
      <Flash notice={firstParam(query.notice)} error={firstParam(query.error)} />
      <StatusTabs tabs={TABS} current={status} basePath="/admin/promotions" />

      {!result.ok ? (
        <div className="alert">{result.error.message}</div>
      ) : result.data.items.length === 0 ? (
        <div className="empty">
          <p>No promotions in this list.</p>
        </div>
      ) : (
        <div className="stack">
          {result.data.items.map((promotion) => {
            const label = PROMOTION_LABELS[promotion.effectiveStatus];
            return (
              <div className="form-panel" key={promotion.id}>
                <div className="section-head">
                  <h3 style={{ margin: 0 }}>{promotion.headline}</h3>
                  <span className={label.badge}>{label.label}</span>
                </div>
                {promotion.body ? <p>{promotion.body}</p> : null}
                <p className="hint">
                  {promotion.carMake} {promotion.carModel} ({promotion.plateNumber}) &middot; owner{' '}
                  {promotion.ownerName} &middot; ends {formatDateTime(promotion.expiresAt)}
                  {canOpenCars ? (
                    <>
                      {' '}
                      &middot; <Link href={`/admin/cars/${promotion.carId}`}>open the car</Link>
                    </>
                  ) : null}
                </p>
                {promotion.hiddenReason ? (
                  <p className="hint">Reason it was hidden: {promotion.hiddenReason}</p>
                ) : null}

                {promotion.status === 'active' ? (
                  <form action={hidePromotionAction} className="inline-form">
                    <input type="hidden" name="id" value={promotion.id} />
                    <input
                      type="text"
                      name="reason"
                      placeholder="Reason (the owner will read it)"
                      minLength={5}
                      maxLength={500}
                      required
                    />
                    <button type="submit" className="btn btn-danger btn-small">
                      Hide promotion
                    </button>
                  </form>
                ) : null}
                {promotion.status === 'hidden' ? (
                  <form action={showPromotionAction}>
                    <input type="hidden" name="id" value={promotion.id} />
                    <button type="submit" className="btn btn-ok btn-small">
                      Restore promotion
                    </button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {result.ok ? (
        <Pager
          basePath="/admin/promotions"
          params={{ status }}
          page={page}
          pageSize={PAGE_SIZE}
          total={result.data.total}
        />
      ) : null}
    </div>
  );
}

// File: frontend/app/admin/promotions/page.tsx
// END OF FILE