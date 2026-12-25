import { ArrowRight, PackageOpen } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import type { StoreData } from '../customerHomeModel';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource } from '../customerInteractions';
import { customerBundleOffer, customerBundlePrice, formatCustomerMoney } from '../customerMoney';
import { CustomerOfferDetails } from './CustomerOfferDetails';
import { StoreImage } from './CustomerMedia';
import { homeBundlePlacements } from './CustomerHomeBundles';

export function CustomerHomeBundleCards({ bundles, user, onBundle, onProduct }: {
  bundles: StoreData[];
  user?: AuthUser | null;
  onBundle: (slug: string, blockNo: number, source?: InteractionSource) => void;
  onProduct: (slug: string, productId: number, source?: InteractionSource) => void;
}) {
  return <div className="customer-home-bundle-grid">{bundles.flatMap(({ store, home }) =>
    homeBundlePlacements(home).map(placement => {
      const products = placement.products;
      const available = products.filter(product => product.availability === 'AVAILABLE').length;
      const title = products.slice(0, 2).map(product => product.name).join(' + ') || 'Store combo';
      return <article key={`${store.storeSlug}/${placement.blockNo}`} className="customer-home-bundle-card" data-store={store.storeSlug} data-placement={placement.blockNo}>
        <div className={`customer-home-bundle-media${products.length === 1 ? ' is-single' : ''}`}>
          <span className="customer-home-bundle-badge">Combo pick</span>
          {products.slice(0, 4).map(product => <button type="button" key={product.productId} aria-label={`View ${product.name}`} onClick={() => {
            const source = placementInteractionSource(store.storeSlug, placement, product.productId);
            recordCustomerInteraction(user, 'CLICK', source);
            onProduct(store.storeSlug, product.productId, source);
          }} className="customer-home-bundle-image">
            <span className="customer-home-bundle-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<PackageOpen size={30} aria-hidden="true" />} /></span>
            <span className="customer-home-bundle-product-name">{product.name}</span>
          </button>)}
        </div>
        <div className="customer-home-bundle-body">
          <span className="customer-home-bundle-kicker">FROM {store.name}</span>
          <h3>{title}{products.length > 2 ? ` + ${products.length - 2} more` : ''}</h3>
          <p className="customer-home-bundle-count">{products.length} {products.length === 1 ? 'item' : 'items'} in this combo</p>
          <div className="customer-home-bundle-summary"><span>Combo total</span><strong>{formatCustomerMoney(customerBundlePrice(placement))}</strong></div>
          <CustomerOfferDetails offer={customerBundleOffer(placement)} />
          <p className="customer-home-bundle-availability">{available === 0 ? 'Out of stock' : available < products.length ? `${available} of ${products.length} items available` : 'All items available'}</p>
          <button type="button" className="customer-home-bundle-cta" aria-label={`View combo: ${title}`} onClick={() => {
            const source = placementInteractionSource(store.storeSlug, placement);
            recordCustomerInteraction(user, 'CLICK', source);
            onBundle(store.storeSlug, placement.blockNo, source);
          }}>View combo <ArrowRight size={20} aria-hidden="true" /></button>
        </div>
      </article>;
    }))}</div>;
}
