import { isCombo } from '../customerRecommendationPlacements';
import { useCallback } from 'react';
import { ArrowLeft, ArrowRight, PackageOpen, ShoppingBag } from 'lucide-react';
import type { CustomerNavigation } from './CustomerStorefrontView';
import { customerApi } from '../customer.api';
import { formatCustomerMoney } from '../customerMoney';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerHeader } from './CustomerHeader';
import { CustomerHomeBundles } from './CustomerHomeBundles';
import { StoreImage } from './CustomerMedia';
import { containerClass } from './CustomerCommerce';
import '../customer-shopping.css';
import '../customer-combo.css';

type Props = CustomerNavigation & { storeSlug: string; blockNo: number; onProduct: (id: number) => void; onBundle: (blockNo: number) => void };

export function CustomerComboDetailView({ storeSlug, blockNo, onProduct, onBundle, onStore, user, onLogin, onHome, onProfile, onLogout, onCart }: Props) {
  const home = useCustomerResource(useCallback(signal => customerApi.home(storeSlug, signal), [storeSlug]));
  const cart = useCustomerCart(storeSlug, user);
  const placement = home.data?.zones.find(zone => zone.name === 'BUNDLE')?.placements.find(item => item.blockNo === blockNo && isCombo(item));
  const otherBundles = home.data?.zones.flatMap(zone => zone.name === 'BUNDLE' ? zone.placements.filter(item => item.blockNo !== blockNo && isCombo(item)) : []) ?? [];
  const products = placement?.products ?? [];
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = products.reduce((sum, product) => sum + product.sellingPrice, 0);
  const title = products.slice(0, 2).map(product => product.name).join(' + ') + (products.length > 2 ? ` + ${products.length - 2} more` : '');
  const addCombo = () => {
    if (!user) { onLogin(); return; }
    if (placement?.bundleKey) void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
    });
  };

  return <div className="customer-shopping customer-combo-detail" lang="en">
    <a className="customer-skip" href="#combo-main">Skip to combo</a>
    <CustomerHeader query="" savedCount={0} savedOnly={false} cartCount={cart.count} openCart={onCart} onLogin={onLogin} onHome={onHome}
      showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout} english />
    <main id="combo-main" className={`${containerClass} customer-combo-main`}>
      <button className="customer-combo-back" onClick={() => onStore(storeSlug)}><ArrowLeft size={17} /> Back to {home.data?.store.name ?? 'store'}</button>
      {home.loading && <p role="status" className="customer-loading">Loading your combo…</p>}
      {home.error && <div className="customer-notice" role="alert">We could not load this combo. <button onClick={home.reload}>Try again</button></div>}
      {!home.loading && !home.error && (!placement || products.length < 2) && <div className="customer-combo-unavailable"><PackageOpen size={35} /><h1>This combo is no longer available</h1><p>The store may have changed its selection.</p><button onClick={() => onStore(storeSlug)}>Explore store <ArrowRight size={17} /></button></div>}
      {placement && products.length >= 2 && <>
        <div className="customer-combo-heading"><span>SHOP TOGETHER · {home.data?.store.name}</span><h1>{title}</h1><p>{products.length} items picked to go well together.</p></div>
        <div className="customer-combo-layout">
          <div className="customer-combo-gallery">{products.map(product => <button key={product.productId} className="customer-combo-gallery-item" onClick={() => onProduct(product.productId)} aria-label={`View ${product.name}`}>
            <span className="customer-combo-gallery-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<PackageOpen size={34} aria-hidden="true" />} /></span>
            <strong>{product.name}</strong>
          </button>)}</div>
          <div className="customer-combo-info">
            <span className="customer-combo-store">FROM {home.data?.store.name}</span>
            <h2>Everything in this combo</h2>
            <ul>{products.map(product => <li key={product.productId}><button onClick={() => onProduct(product.productId)}>{product.name}</button><span>{formatCustomerMoney(product.sellingPrice)}</span>{product.availability !== 'AVAILABLE' && <small>Out of stock</small>}</li>)}</ul>
            <div className="customer-combo-total"><span>Combined price</span><strong>{formatCustomerMoney(total)}</strong></div>
            <p className="customer-combo-stock">{available === products.length ? 'All items available' : `${available} of ${products.length} items available`}</p>
            {cart.message && <p className="customer-combo-message" role="status">{cart.message}</p>}
            {cart.components && <ul className="customer-combo-message" aria-label="Combo items added">{cart.components.map(item => <li key={item.productId}>{products.find(product => product.productId === item.productId)?.name ?? 'Product in this combo'} · Added {item.added}/{item.requested}</li>)}</ul>}
            <button className="customer-combo-add" disabled={!placement.bundleKey || available === 0 || cart.blocked} onClick={addCombo}><ShoppingBag size={18} />{!placement.bundleKey ? 'Combo unavailable' : available === 0 ? 'Out of stock' : user ? 'Add combo to cart' : 'Sign in to add combo'}</button>
            <button className="customer-combo-store-button" onClick={() => onStore(storeSlug)}>Explore {home.data?.store.name} <ArrowRight size={17} /></button>
          </div>
        </div>
        {home.data && otherBundles.length > 0 && <section className="customer-combo-more" aria-labelledby="customer-combo-more-title">
          <div className="customer-combo-more-heading"><div><span>KEEP EXPLORING</span><h2 id="customer-combo-more-title">More combos from this store</h2></div><button onClick={() => onStore(storeSlug)}>Explore store <ArrowRight size={17} /></button></div>
          <CustomerHomeBundles bundles={[{ store: home.data.store, home: { ...home.data, zones: [{ name: 'BUNDLE', placements: otherBundles }] } }]}
            onBundle={(_, nextBlockNo) => onBundle(nextBlockNo)} onProduct={(_, productId) => onProduct(productId)} />
        </section>}
      </>}
    </main>
  </div>;
}
