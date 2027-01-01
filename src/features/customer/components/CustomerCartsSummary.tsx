import { customerStyle } from '../customerDesign';
import { StoreIndustry } from './CustomerSurface';
import { CustomerAmountRows } from './CustomerAmountRows';
import { ArrowRight } from 'lucide-react';
import type { CartView } from '../customer.types';
import { customerCartsItemCount } from '../customerCartOverview';
import { formatCustomerMoney } from '../customerMoney';
import { ProductImage } from './CustomerMedia';
import { CustomerStoreLogo } from './CustomerStoreLogo';
import '../customer-carts-overview.css';

export function CustomerCartsSummary({ carts, onOpenCart, compact = false }: {
  carts: CartView[];
  onOpenCart: (storeSlug: string) => void;
  compact?: boolean;
}) {
  return <div className={`customer-carts-overview${compact ? ' is-compact' : ''}`}>
    {carts.map(cart => <StoreIndustry.Provider key={cart.store.storeSlug} value={cart.store.industry}>
      <section className="customer-carts-store" style={customerStyle(cart.store.industry)} aria-label={`Cart at ${cart.store.name}`}>
      <div className="customer-carts-store-heading"><h3 className="flex items-center gap-2">
        {!compact && <CustomerStoreLogo store={cart.store} className="size-9" />}{cart.store.name}
      </h3>{!compact && <span>{customerCartsItemCount([cart])} {customerCartsItemCount([cart]) === 1 ? 'item' : 'items'}</span>}</div>
      <ul>{cart.items.map(line => <li key={line.itemId}>
        <span className="customer-carts-item-image"><ProductImage src={line.imageUrl} name={line.name ?? 'Product'} english /></span>
        <span className="customer-carts-item-name"><strong>{line.name ?? 'Product no longer available'}</strong><small>{compact ? `Quantity: ${line.quantity}` : `${line.quantity} × ${formatCustomerMoney(line.unitPrice)}`}</small></span>
        <strong className="customer-carts-item-price">{formatCustomerMoney(line.lineTotal)}</strong>
      </li>)}</ul>
      <div className="customer-carts-store-footer">{!compact && <div className="customer-carts-store-amounts">
          <CustomerAmountRows subtotal={cart.subtotal} savings={cart.savings} />
          <div className="is-total"><span>Amount to pay</span> <strong>{formatCustomerMoney(cart.subtotal)}</strong></div>
        </div>}
        <button type="button" onClick={() => onOpenCart(cart.store.storeSlug)}>{compact ? 'View cart' : 'Review cart'} <ArrowRight size={17} aria-hidden="true" /></button>
      </div>
      </section>
    </StoreIndustry.Provider>)}
  </div>;
}
