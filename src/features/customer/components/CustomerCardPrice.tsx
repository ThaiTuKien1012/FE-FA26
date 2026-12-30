import type { PromotionOffer, StoreProduct } from '../customer.types';
import { customerOfferLabel, customerProductPrice, formatCustomerMoney as money } from '../customerMoney';

/** The old price struck through and the short label, so colour is not the only sign of an offer. */
export function CustomerWasPrice({ offer }: { offer?: PromotionOffer | null }) {
  if (!offer) return null;
  return <p className="customer-card-was" data-offer>
    <span className="sr-only">Was </span><s>{money(offer.referencePrice)}</s> <em className="customer-card-tag">{customerOfferLabel(offer)}</em>
  </p>;
}

export function CustomerCardPrice({ product, unit }: { product: StoreProduct; unit: string }) {
  return <p className="customer-card-now"><strong>{money(customerProductPrice(product))}</strong> <span>/ {unit}</span></p>;
}
