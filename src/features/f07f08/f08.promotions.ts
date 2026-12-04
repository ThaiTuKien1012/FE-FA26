import { authService } from '../../services/authService';
import type { LayoutView } from './f07f08.api';

type DiscountType = 'PERCENT' | 'FIXED_AMOUNT' | 'FIXED_PRICE';
type Target = { key: string; type: 'PRODUCT' | 'BUNDLE'; productId: number | null; blockNo: number; label: string };
export interface PromotionDraft {
  discountType: DiscountType; discountValue: string; startsAt: string; endsAt: string;
  allowBelowCost: boolean; belowCostReason: string;
}
export interface PromotionRecord {
  promotionId: number; layoutId: number; type: Target['type']; productId: number | null; blockNo: number;
  discountType: DiscountType; discountValue: number; startsAt: string; endsAt: string; version: number;
  allowBelowCost: boolean; belowCostReason: string | null; activatedAt: string | null;
}

export function promotionTargets(layout: Pick<LayoutView, 'role' | 'placements'>): Target[] {
  const rows = layout.placements.filter(row => row.valid);
  const targets: Target[] = rows.filter(row => row.zone === 'PROMOTION').map(row => ({
    key: `product:${row.productId}:${row.blockNo}`, type: 'PRODUCT', productId: row.productId,
    blockNo: row.blockNo, label: row.productName,
  }));
  if (layout.role === 'B') {
    const bundles = new Map<number, Set<number>>();
    for (const row of layout.placements.filter(row => row.zone === 'BUNDLE')) {
      const ids = bundles.get(row.blockNo) ?? new Set<number>();
      ids.add(row.productId); bundles.set(row.blockNo, ids);
    }
    for (const [blockNo, ids] of bundles) {
      if (ids.size >= 2 && ids.size <= 4 && layout.placements.filter(row => row.zone === 'BUNDLE' && row.blockNo === blockNo).every(row => row.valid)) {
        targets.push({ key: `bundle:${blockNo}`, type: 'BUNDLE', productId: null, blockNo, label: `Bundle Block ${blockNo}` });
      }
    }
  }
  return targets;
}

function utc(value: string) {
  const date = new Date(value + 'Z');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) || !Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 16) !== value) {
    throw new Error('Enter a valid UTC time.');
  }
  return date.toISOString();
}

export function promotionPayload(layoutId: number, target: Target, draft: PromotionDraft) {
  const { discountType, allowBelowCost } = draft;
  if ((target.type === 'BUNDLE' && discountType === 'FIXED_AMOUNT') || (target.type === 'PRODUCT' && discountType === 'FIXED_PRICE')) {
    throw new Error('That discount type is not available for this target.');
  }
  const discountValue = Number(draft.discountValue);
  if (!draft.discountValue.trim() || !Number.isFinite(discountValue) || discountValue < 0) throw new Error('Enter a nonnegative discount.');
  if (discountType === 'PERCENT' && discountValue > 100) throw new Error('Percent must be between 0 and 100.');
  const startsAt = utc(draft.startsAt), endsAt = utc(draft.endsAt);
  if (endsAt <= startsAt) throw new Error('The offer must end after it starts.');
  const belowCostReason = draft.belowCostReason.trim();
  if (allowBelowCost && !belowCostReason) throw new Error('Enter a reason for a below-cost offer.');
  return { layoutId, type: target.type, productId: target.productId, blockNo: target.blockNo,
    discountType, discountValue, startsAt, endsAt, allowBelowCost, belowCostReason: allowBelowCost ? belowCostReason : null };
}

async function request<T>(campaignId: number, suffix = '', options: RequestInit = {}): Promise<T> {
  const result = await authService.request(`/api/campaigns/${campaignId}/promotions${suffix}`, options);
  if (!result.ok) {
    const body = await result.json().catch(() => null);
    throw new Error(body?.error ?? 'Unable to complete the promotion request.');
  }
  return result.status === 204 ? undefined as T : result.json();
}
export const promotionApi = {
  list: (campaignId: number) => request<PromotionRecord[]>(campaignId),
  save: (campaignId: number, body: ReturnType<typeof promotionPayload>, current?: PromotionRecord) =>
    request<PromotionRecord>(campaignId, current ? `/${current.promotionId}` : '', {
      method: current ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(current ? { ...body, expectedVersion: current.version } : body),
    }),
  remove: (campaignId: number, id: number) => request<void>(campaignId, `/${id}`, { method: 'DELETE' }),
};
