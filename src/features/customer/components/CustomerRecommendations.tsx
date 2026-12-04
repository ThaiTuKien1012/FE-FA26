import type { ReactNode } from 'react';
import type { AuthUser } from '../../../services/authService';
import { placementInteractionSource, recordCustomerInteraction, type OpenCustomerProduct } from '../customerInteractions';
import type { Placement, StoreHome, StoreProduct } from '../customer.types';
import { customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import { ProductImage } from './CustomerMedia';
import '../customer-shopping.css';

const labels: Record<string, string> = { BANNER: 'Featured Products', BUNDLE: 'Recommended Bundles', CROSS_SELL: 'Pairs well with', FBT: 'Frequently Bought Together' };

// F09 is the only authority on visibility and order. Never rank, truncate, or reconstruct
// recommendations from catalogue data. An empty BUNDLE is still a visible placement.
export function CustomerRecommendations({ home, card, user, onProduct, onStore, onBundle, blocked = false, onlyBundles = false }: {
  home: StoreHome; card: (product: StoreProduct, placement: Placement) => ReactNode;
  user?: AuthUser | null; onProduct: OpenCustomerProduct; onStore?: () => void;
  onBundle?: (placement: Placement) => void; blocked?: boolean; onlyBundles?: boolean;
}) {
  const trackPlacement = (placement: Placement, productId?: number) => {
    const source = placementInteractionSource(home.store.storeSlug, placement, productId);
    recordCustomerInteraction(user, 'CLICK', source);
    return source;
  };
  const openProduct = (placement: Placement, id: number) => onProduct(id, trackPlacement(placement, id));
  const zoneTitle = (name: string) => labels[name] ?? 'More from this store';
  return <div className="customer-recommendations" data-store={home.store.storeSlug}>
    {home.zones.map((zone, index) => zone.placements.length > 0 && (!onlyBundles || zone.name === 'BUNDLE') && <section key={`${zone.name}/${index}`}
      className="customer-zone" data-zone={zone.name} aria-label={`${zoneTitle(zone.name)} — ${home.store.name}`}>
      <div className="customer-zone-heading"><div>
        <h3>{zoneTitle(zone.name)}</h3></div>
      </div>
      <div className="customer-zone-blocks">{zone.placements.map(placement => {
        const allUnavailable = placement.products.every(product => product.availability !== 'AVAILABLE');
        return <article key={placement.blockNo} className={`customer-placement customer-placement-${placement.type.toLowerCase()}`}
          data-placement={placement.blockNo} data-position={placement.startPosition} data-type={placement.type}>
          {placement.type === 'BUNDLE' ? <>
            <div className="customer-bundle-products">{placement.products.map(product => <button key={product.productId}
              className="customer-bundle-product" data-product-id={product.productId} onClick={() => openProduct(placement, product.productId)}>
              <span className="customer-bundle-image"><ProductImage src={product.imageUrl} name={product.name} /></span>
              <span><strong>{product.name}</strong><span className="customer-bundle-price">{money(product.sellingPrice)}</span>
                {product.availability === 'OUT_OF_STOCK' && <span className="customer-stock-out">Out of Stock</span>}</span>
            </button>)}</div>
            {placement.products.length === 0 && <p className="customer-empty-note">Currently unavailable.</p>}
            {placement.products.some(product => product.availability === 'OUT_OF_STOCK') && !allUnavailable && <p className="customer-empty-note">Only available items can be added.</p>}
            <div className="customer-bundle-footer"><span>{placement.products.length} items</span>
              {onBundle ? <button className="customer-button" disabled={blocked || !placement.bundleKey || allUnavailable} onClick={() => {
                recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', placementInteractionSource(home.store.storeSlug, placement));
                onBundle(placement);
              }}>
                {!placement.products.length || !placement.bundleKey ? 'Unavailable' : allUnavailable ? 'Out of Stock' : 'Add bundle to cart'}</button>
                : <button className="customer-button" onClick={() => { if (onStore) { trackPlacement(placement); onStore(); } }}>Shop this collection</button>}
            </div>
          </> : placement.type === 'BANNER' ? <div className="customer-banner-products">{placement.products.map(product => <div key={product.productId} data-product-id={product.productId} className="customer-banner-product">
            <div className="customer-banner-copy">
              <h4>{product.name}</h4>
              <strong className="customer-banner-price">{money(customerProductPrice(product))}</strong>
              <button className="customer-button customer-button-light" onClick={() => openProduct(placement, product.productId)}>View product</button></div>
            <button className="customer-banner-image" aria-label={`View ${product.name}`} onClick={() => openProduct(placement, product.productId)}><ProductImage src={product.imageUrl} name={product.name} /></button>
          </div>)}</div> : <div className="customer-recommendation-grid">{placement.products.map(product => card(product, placement))}</div>}
        </article>;
      })}</div>
    </section>)}
  </div>;
}

export function CustomerDefaultCatalog({ home, card }: { home: StoreHome; card: (product: StoreProduct) => ReactNode }) {
  return <div className="customer-default-catalog">{home.catalog.map((group, index) => <section key={`${group.categoryId}/${index}`} className="customer-catalog-category" data-category={group.categoryId ?? 'uncategorized'}>
    <div className="customer-zone-heading"><h3>{group.name}</h3><span>{group.products.length} products</span></div>
    <div className="customer-recommendation-grid">{group.products.map(card)}</div>
  </section>)}</div>;
}
