import { useTranslate } from '../../i18n/LanguageProvider';
import { english, type Translate } from '../../i18n/translate';
import type { Placement, PromotionOffer, StoreProduct } from './customer.types';
import { formatWholeVnd } from '../../utils/money';

export function formatCustomerMoney(value: number | null | undefined, t: Translate = english): string {
  return value == null ? t('common.priceUnavailable') : formatWholeVnd(value);
}

/** Prices look the same in both languages; only a missing price is a text. */
export function useCustomerMoney() {
  const t = useTranslate();
  return (value: number | null | undefined) => formatCustomerMoney(value, t);
}

export function customerProductPrice(product: StoreProduct): number {
  return product.promotion?.promotionalPrice ?? product.sellingPrice;
}

/** "-15%" from the two prices the backend returned, for display only; use the amount when rounding would imply no discount or a free item. */
export function customerOfferLabel(offer: PromotionOffer): string {
  const percent = offer.referencePrice > 0 ? Math.round((offer.referencePrice - offer.promotionalPrice) / offer.referencePrice * 100) : 0;
  return percent > 0 && (percent < 100 || offer.promotionalPrice === 0) ? `-${percent}%` : `-${formatCustomerMoney(offer.discountAmount)}`;
}

/** The bundle offer, only when it can apply: the cart gives it to complete bundles alone. */
export function customerBundleOffer(placement: Placement): PromotionOffer | undefined {
  return placement.promotion && placement.products.every(product => product.availability === 'AVAILABLE') ? placement.promotion : undefined;
}

export function customerBundlePrice(placement: Placement): number | null {
  if (!placement.products.length) return null;
  return customerBundleOffer(placement)?.promotionalPrice ?? placement.products.reduce((sum, product) => sum + product.sellingPrice, 0);
}
