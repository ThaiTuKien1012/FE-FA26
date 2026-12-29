import type { AuthUser } from '../../../services/authService';
import type { Placement, StoreSummary } from '../customer.types';
import type { OpenCustomerBundle, OpenCustomerProduct } from '../customerInteractions';
import type { useCustomerCart } from '../hooks/useCustomerCart';
import { CustomerHomeBundles } from './CustomerHomeBundles';

/** The combos that hold the product on screen, as the same combo cards as everywhere else. */
export function CustomerRelatedCombos({ combos, store, storeCart, user, loading, onLogin, onReload, onBundle, onProduct }: {
  combos: Placement[];
  store: StoreSummary;
  storeCart: ReturnType<typeof useCustomerCart>;
  user?: AuthUser | null;
  loading: boolean;
  onLogin: () => void;
  onReload: () => void;
  onBundle: OpenCustomerBundle;
  onProduct: OpenCustomerProduct;
}) {
  if (!combos.length) return null;
  return <section className="customer-product-related customer-related-combos" aria-labelledby="product-combos-title" data-module="BUNDLE">
    <div className="customer-product-related-heading">
      <span className="customer-product-category">SHOP TOGETHER</span>
      <h2 id="product-combos-title">More to enjoy together</h2>
      <p>Explore products paired with this item.</p>
    </div>
    <CustomerHomeBundles storeCart={storeCart} user={user} loading={loading} onLogin={onLogin} onReload={onReload}
      bundles={[{ store, home: { store, campaignName: null, fallbackType: null, catalog: [], zones: [{ name: 'BUNDLE', placements: combos }] } }]}
      onBundle={(_, blockNo, source) => onBundle(blockNo, source)} onProduct={(_, productId, source) => onProduct(productId, source)} />
  </section>;
}
