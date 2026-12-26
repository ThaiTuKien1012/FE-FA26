import { authService } from '../../services/authService';
import { formatWholeVnd } from '../../utils/money';
import type { LayoutView } from './f07f08.api';

type DiscountType = 'PERCENT' | 'FIXED_AMOUNT' | 'FIXED_PRICE';
type Target = { key: string; type: 'PRODUCT' | 'BUNDLE'; productId: number | null; blockNo: number; label: string; componentIds: number[] };
export interface PromotionDraft {
  discountType: DiscountType; discountValue: string; startsAt: string; endsAt: string;
  allowBelowCost: boolean; belowCostReason: string;
}
export interface PromotionRecord {
  promotionId: number; layoutId: number; type: Target['type']; productId: number | null; blockNo: number;
  discountType: DiscountType; discountValue: number; startsAt: string; endsAt: string; version: number;
  allowBelowCost: boolean; belowCostReason: string | null; activatedAt: string | null;
  referencePrice: number | null; referenceCost: number | null; finalPrice: number | null; approvedBy: number | null;
}

type OfferTarget = Pick<PromotionRecord, 'layoutId' | 'productId' | 'blockNo'>;
type NamedLayout = Pick<LayoutView, 'layoutId' | 'placements'>;

export function promotionTargetKey(record: Pick<PromotionRecord, 'type' | 'productId' | 'blockNo'>): string {
  return record.type === 'BUNDLE' ? `bundle:${record.blockNo}` : `product:${record.productId}:${record.blockNo}`;
}

export function promotionDiscountLabel(record: Pick<PromotionRecord, 'discountType' | 'discountValue'>): string {
  if (record.discountType === 'PERCENT') return `${record.discountValue}% off`;
  const value = formatWholeVnd(record.discountValue);
  return record.discountType === 'FIXED_AMOUNT' ? `${value} off` : `Fixed price ${value}`;
}

function bundleLabel(placements: LayoutView['placements'], blockNo: number): string {
  const names = placements.filter(row => row.zone === 'BUNDLE' && row.blockNo === blockNo).map(row => row.productName);
  return names.length ? `${names.join(' + ')} (Bundle Block ${blockNo})` : `Bundle Block ${blockNo}`;
}

/** The product or bundle an offer is for, as people know it. */
export function promotionLabel(record: OfferTarget, layouts: readonly NamedLayout[]): string {
  const placements = layouts.find(layout => layout.layoutId === record.layoutId)?.placements ?? [];
  if (record.productId === null) return bundleLabel(placements, record.blockNo);
  return placements.find(row => row.productId === record.productId)?.productName ?? 'a product no longer on this layout';
}

/** The Backend names an offer by its id ("Promotion 4 …"). Say which product or bundle it is instead. */
export function namePromotions(text: string, records: readonly (OfferTarget & Pick<PromotionRecord, 'promotionId'>)[],
  layouts: readonly NamedLayout[]): string {
  const offer = (id: string) => {
    const record = records.find(item => item.promotionId === Number(id));
    return record ? promotionLabel(record, layouts) : 'another campaign';
  };
  const product = (id: string) => layouts.flatMap(layout => layout.placements).find(row => row.productId === Number(id))?.productName ?? 'another product';
  return text
    .replace(/\bPromotions (\d+) and (\d+)\b/g, (_, first, second) => `The offers for ${offer(first)} and ${offer(second)}`)
    .replace(/\bPromotion (\d+)\b/g, (_, id) => `The offer for ${offer(id)}`)
    .replace(/\boverlap for product\(s\) \[([\d, ]+)\]/g, (_, ids: string) => `overlap for ${ids.split(/,\s*/).map(product).join(', ')}`);
}

export function promotionTargets(layout: Pick<LayoutView, 'role' | 'placements'>): Target[] {
  const rows = layout.placements.filter(row => row.valid);
  const targets: Target[] = rows.filter(row => row.zone === 'PROMOTION').map(row => ({
    key: `product:${row.productId}:${row.blockNo}`, type: 'PRODUCT', productId: row.productId,
    blockNo: row.blockNo, label: row.productName, componentIds: [row.productId],
  }));
  if (layout.role === 'B') {
    const bundles = new Map<number, Set<number>>();
    for (const row of layout.placements.filter(row => row.zone === 'BUNDLE')) {
      const ids = bundles.get(row.blockNo) ?? new Set<number>();
      ids.add(row.productId); bundles.set(row.blockNo, ids);
    }
    for (const [blockNo, ids] of bundles) {
      if (ids.size >= 2 && ids.size <= 4 && layout.placements.filter(row => row.zone === 'BUNDLE' && row.blockNo === blockNo).every(row => row.valid)) {
        targets.push({ key: `bundle:${blockNo}`, type: 'BUNDLE', productId: null, blockNo, label: bundleLabel(layout.placements, blockNo), componentIds: [...ids] });
      }
    }
  }
  return targets;
}

const centsFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false });
const cents = (value: number) => Math.round(Number(centsFormat.format(value)) * 100);

function discountNumber(target: Target, { discountType, discountValue }: Pick<PromotionDraft, 'discountType' | 'discountValue'>): number {
  if ((target.type === 'BUNDLE' && discountType === 'FIXED_AMOUNT') || (target.type === 'PRODUCT' && discountType === 'FIXED_PRICE')) {
    throw new Error('That discount type is not available for this target.');
  }
  const value = Number(discountValue);
  if (!discountValue.trim() || !Number.isFinite(value) || value < 0) throw new Error('Enter a nonnegative discount.');
  if (discountType === 'PERCENT' && value > 100) throw new Error('Percent must be between 0 and 100.');
  return value;
}

/** Catalog-based estimate. The Backend checks eligibility, costs and overlaps when validating offers. */
export function previewPromotionPrice(target: Target, products: readonly { sellingPrice: number; costPrice: number }[],
  draft: Pick<PromotionDraft, 'discountType' | 'discountValue'>) {
  if (products.length !== target.componentIds.length) return null;
  const standard = cents(products.reduce((total, product) => total + product.sellingPrice, 0));
  const cost = cents(products.reduce((total, product) => total + product.costPrice, 0));
  if (!Number.isSafeInteger(standard) || !Number.isSafeInteger(cost)) return null;
  if (!draft.discountValue.trim()) return { standardPrice: standard / 100, estimatedPrice: null, belowCost: false };
  const value = cents(discountNumber(target, draft));
  if (!Number.isSafeInteger(value)) return null;
  let estimate = value;
  if (draft.discountType === 'PERCENT') estimate = Number((BigInt(standard) * BigInt(10000 - value) + 5000n) / 10000n);
  else if (draft.discountType === 'FIXED_AMOUNT') estimate = Math.max(0, standard - value);
  else if (value > standard) throw new Error('Fixed promotional price cannot exceed the standard price.');
  return { standardPrice: standard / 100, estimatedPrice: estimate / 100, belowCost: estimate < cost };
}

// Offer times are entered and shown in Vietnam time (UTC+07:00, no daylight saving) and sent as UTC instants.
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const vietnamIso = (date: Date) => new Date(date.valueOf() + VIETNAM_OFFSET_MS).toISOString();

/** An instant as the Vietnam time value of a datetime-local input. */
export function promotionTimeInput(instant: string): string {
  return vietnamIso(new Date(instant)).slice(0, 19).replace(/:00$/, '');
}

function utc(value: string, original?: string) {
  if (original && value === promotionTimeInput(original)) return original;
  const date = new Date(value + '+07:00');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(value)
    || !Number.isFinite(date.valueOf()) || vietnamIso(date).slice(0, value.length) !== value) {
    throw new Error('Enter a valid time.');
  }
  return date.toISOString();
}

export function promotionPayload(layoutId: number, target: Target, draft: PromotionDraft,
  original?: Pick<PromotionRecord, 'startsAt' | 'endsAt'>) {
  const { discountType, allowBelowCost } = draft;
  const discountValue = discountNumber(target, draft);
  const startsAt = utc(draft.startsAt, original?.startsAt), endsAt = utc(draft.endsAt, original?.endsAt);
  const comparable = (instant: string) => instant.replace(/(?:\.(\d+))?Z$/, (_, fraction = '') => '.' + fraction.padEnd(9, '0') + 'Z');
  if (comparable(endsAt) <= comparable(startsAt)) throw new Error('The offer must end after it starts.');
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
  list: (campaignId: number, signal?: AbortSignal) => request<PromotionRecord[]>(campaignId, '', { signal }),
  detail: (campaignId: number, id: number, signal?: AbortSignal) => request<PromotionRecord>(campaignId, `/${id}`, { signal }),
  save: (campaignId: number, body: ReturnType<typeof promotionPayload>, current?: PromotionRecord) =>
    request<PromotionRecord>(campaignId, current ? `/${current.promotionId}` : '', {
      method: current ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(current ? { ...body, expectedVersion: current.version } : body),
    }),
  validate: (campaignId: number, layoutId: number) => request<{ valid: boolean; errors: string[] }>(
    campaignId, `/validation?layoutId=${layoutId}`, { method: 'POST' }),
  remove: (campaignId: number, id: number) => request<void>(campaignId, `/${id}`, { method: 'DELETE' }),
};
