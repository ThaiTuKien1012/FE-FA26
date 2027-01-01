import { useTranslate } from '../../../i18n/LanguageProvider';
import type { StoreProduct } from '../customer.types';
import { unitLabel } from '../data/customerLocale';
import { customerOfferLabel, customerProductPrice, formatCustomerMoney as money, type ComboPrice, type OfferAmounts } from '../customerMoney';

/** The old price struck through and the short label, so colour is not the only sign of an offer. */
export function CustomerWasPrice({ offer }: { offer?: OfferAmounts | null }) {
  const t = useTranslate();
  if (!offer) return null;
  return <p className="customer-card-was" data-offer>
    <span className="sr-only">{t('product.was')}</span><s>{money(offer.referencePrice)}</s> <em className="customer-card-tag">{customerOfferLabel(offer)}</em>
  </p>;
}

/** What one combo costs in the cart, and what that price stands for. */
export function CustomerComboTotal({ price, className, label }: { price: ComboPrice; className: string; label: 'combo.total' | 'combo.price' }) {
  const t = useTranslate();
  if (price.kind === 'none') return <p className={className} data-combo-price="none"><strong>{t('combo.outOfStock')}</strong></p>;
  if (price.kind === 'unknown') return <p className={className} data-combo-price="unknown"><span>{t('combo.priceInCart')}</span></p>;
  return <p className={className} data-combo-price={price.kind}>
    <span>{t(price.kind === 'available' ? 'combo.availablePrice' : label)}</span><strong>{money(price.total)}</strong>
  </p>;
}

/** The price before discount of a combo, only when the cart gives that discount. */
export function CustomerComboWas({ price }: { price: ComboPrice }) {
  if (!('before' in price) || price.before === null) return null;
  return <CustomerWasPrice offer={{ referencePrice: price.before, promotionalPrice: price.total, discountAmount: price.before - price.total }} />;
}

export function CustomerCardPrice({ product }: { product: StoreProduct }) {
  const t = useTranslate();
  return <p className="customer-card-now"><strong>{money(customerProductPrice(product))}</strong> <span>/ {unitLabel(product.unit, t)}</span></p>;
}
