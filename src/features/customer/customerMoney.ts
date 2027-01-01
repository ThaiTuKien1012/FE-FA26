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

export type OfferAmounts = Pick<PromotionOffer, 'referencePrice' | 'discountAmount' | 'promotionalPrice'>;

/** "-15%" from the two prices the backend returned, for display only; use the amount when rounding would imply no discount or a free item. */
export function customerOfferLabel(offer: OfferAmounts): string {
  const percent = offer.referencePrice > 0 ? Math.round((offer.referencePrice - offer.promotionalPrice) / offer.referencePrice * 100) : 0;
  return percent > 0 && (percent < 100 || offer.promotionalPrice === 0) ? `-${percent}%` : `-${formatCustomerMoney(offer.discountAmount)}`;
}

/**
 * What the cart asks for one combo put into an empty cart. It follows CartService (DEC-20270101-02):
 * one of each product that can be added; the combo offer alone when every product of the combo is added,
 * otherwise the price of each product with its own promotion.
 */
export type ComboPrice =
  | { kind: 'complete' | 'available'; total: number; before: number | null; offer?: PromotionOffer }
  /** Nothing can be added. */
  | { kind: 'none' }
  /** The Store's answer does not say whether the cart gives the combo offer, so no number is shown. */
  | { kind: 'unknown' };

const sum = (values: number[]) => Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;

export function customerComboPrice({ products, promotion }: Placement): ComboPrice {
  const added = products.filter(product => product.availability === 'AVAILABLE');
  if (!added.length) return { kind: 'none' };
  const standard = sum(added.map(product => product.sellingPrice));
  const price = (kind: 'complete' | 'available', total: number) => ({ kind, total, before: standard > total ? standard : null });
  const complete = added.length === products.length;
  // An offer always belongs to a combo of two or more, so a single product is what is left of one.
  if (promotion && complete && products.length > 1) {
    // Prices cannot change during an offer. Another sum means a product is missing from the answer, or a price moved before the offer began.
    if (promotion.referencePrice !== standard) return { kind: 'unknown' };
    return { ...price('complete', promotion.promotionalPrice), offer: promotion };
  }
  return price(complete && !promotion ? 'complete' : 'available', sum(added.map(customerProductPrice)));
}
