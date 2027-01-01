import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PromotionOffer, StoreProduct } from '../customer.types';
import { unitLabel } from '../data/customerLocale';
import { customerOfferLabel, customerProductPrice, formatCustomerMoney as money } from '../customerMoney';

/** The old price struck through and the short label, so colour is not the only sign of an offer. */
export function CustomerWasPrice({ offer }: { offer?: PromotionOffer | null }) {
  const t = useTranslate();
  if (!offer) return null;
  return <p className="customer-card-was" data-offer>
    <span className="sr-only">{t('product.was')}</span><s>{money(offer.referencePrice)}</s> <em className="customer-card-tag">{customerOfferLabel(offer)}</em>
  </p>;
}

export function CustomerCardPrice({ product }: { product: StoreProduct }) {
  const t = useTranslate();
  return <p className="customer-card-now"><strong>{money(customerProductPrice(product))}</strong> <span>/ {unitLabel(product.unit, t)}</span></p>;
}
