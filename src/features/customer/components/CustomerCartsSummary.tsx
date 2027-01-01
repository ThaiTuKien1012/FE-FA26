import { useTranslate } from '../../../i18n/LanguageProvider';
import { customerStyle } from '../customerDesign';
import { StoreIndustry } from './CustomerSurface';
import { CustomerAmountRows } from './CustomerAmountRows';
import { ArrowRight } from 'lucide-react';
import type { CartView } from '../customer.types';
import { customerCartsItemCount } from '../customerCartOverview';
import { useCustomerMoney } from '../customerMoney';
import { ProductImage } from './CustomerMedia';
import { CustomerStoreLogo } from './CustomerStoreLogo';
import '../customer-carts-overview.css';

export function CustomerCartsSummary({ carts, onOpenCart, compact = false }: {
  carts: CartView[];
  onOpenCart: (storeSlug: string) => void;
  compact?: boolean;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  return <div className={`customer-carts-overview${compact ? ' is-compact' : ''}`}>
    {carts.map(cart => <StoreIndustry.Provider key={cart.store.storeSlug} value={cart.store.industry}>
      <section className="customer-carts-store" style={customerStyle(cart.store.industry)} aria-label={t('cart.at', { store: cart.store.name })}>
      <div className="customer-carts-store-heading"><h3 className="flex items-center gap-2">
        {!compact && <CustomerStoreLogo store={cart.store} className="size-9" />}{cart.store.name}
      </h3>{!compact && <span>{t('common.itemCount', { count: customerCartsItemCount([cart]) })}</span>}</div>
      <ul>{cart.items.map(line => <li key={line.itemId}>
        <span className="customer-carts-item-image"><ProductImage src={line.imageUrl} name={line.name ?? t('common.product')} /></span>
        <span className="customer-carts-item-name"><strong>{line.name ?? t('common.productGone')}</strong><small>{compact ? t('cart.quantityOf', { quantity: line.quantity }) : `${line.quantity} × ${money(line.unitPrice)}`}</small></span>
        <strong className="customer-carts-item-price">{money(line.lineTotal)}</strong>
      </li>)}</ul>
      <div className="customer-carts-store-footer">{!compact && <div className="customer-carts-store-amounts">
          <CustomerAmountRows subtotal={cart.subtotal} savings={cart.savings} />
          <div className="is-total"><span>{t('common.amountToPay')}</span> <strong>{money(cart.subtotal)}</strong></div>
        </div>}
        <button type="button" onClick={() => onOpenCart(cart.store.storeSlug)}>{t(compact ? 'common.viewCart' : 'cart.reviewCart')} <ArrowRight size={17} aria-hidden="true" /></button>
      </div>
      </section>
    </StoreIndustry.Provider>)}
  </div>;
}
