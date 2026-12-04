import { useCallback, useState } from 'react';
import { ArrowLeft, ArrowRight, PackageOpen, ShoppingBag } from 'lucide-react';
import type { CustomerNavigation } from './CustomerStorefrontView';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerApi } from '../customer.api';
import { customerBundlePrice, formatCustomerMoney } from '../customerMoney';
import { isCombo } from '../customerRecommendationPlacements';
import type { Placement } from '../customer.types';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerHeader } from './CustomerHeader';
import { comboTitle, CustomerBundleResult, CustomerComboCard } from './CustomerPlacementModules';
import { StoreImage } from './CustomerMedia';
import { containerClass } from './CustomerCommerce';
import '../customer-shopping.css';
import '../customer-combo.css';

type Props = CustomerNavigation & { storeSlug: string; blockNo: number; interactionSource?: InteractionSource; onProduct: OpenCustomerProduct; onBundle: OpenCustomerBundle };

export function CustomerComboDetailView({ storeSlug, blockNo, interactionSource, onProduct, onBundle, onStore, user, onLogin, onHome, onProfile, onLogout, onCart }: Props) {
  const home = useCustomerResource(useCallback(signal => customerApi.home(storeSlug, signal), [storeSlug]));
  const cart = useCustomerCart(storeSlug, user);
  const [feedback, setFeedback] = useState<Placement>();
  const placement = home.data?.zones.find(zone => zone.name === 'BUNDLE')?.placements.find(item => item.blockNo === blockNo && isCombo(item));
  const otherBundles = home.data?.zones.flatMap(zone => zone.name === 'BUNDLE' ? zone.placements.filter(item => item.blockNo !== blockNo && isCombo(item)) : []) ?? [];
  const products = placement?.products ?? [];
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = placement ? customerBundlePrice(placement) : null;
  const title = comboTitle(products);
  const addBundle = (bundle: Placement) => {
    if (!user) { onLogin(); return; }
    if (!bundle.bundleKey) return;
    setFeedback(bundle);
    void cart.mutate({ kind: 'bundle', bundleKey: bundle.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
    });
  };
  const displayedSource = placementInteractionSource(storeSlug, placement);
  // A refresh may resolve the same block number from a different revision.
  const source = interactionSource && interactionSource.interactionKey !== displayedSource?.interactionKey ? undefined : displayedSource;
  const openProduct = (productId: number) => {
    const productSource = source && placementInteractionSource(storeSlug, placement, productId);
    recordCustomerInteraction(user, 'CLICK', productSource);
    onProduct(productId, productSource);
  };
  const bundleFeedback = (target: Placement) => (feedback?.blockNo === target.blockNo || (!feedback && target === placement))
    && (cart.message || cart.pending) && <div className="customer-reco-feedback" role="status">
      {cart.pending && !cart.message ? <p>{feedback ? 'Adding bundle…' : 'Loading cart…'}</p> : <>
        <p>{cart.message}</p>
        {cart.components && feedback && <CustomerBundleResult components={cart.components} products={feedback.products} />}
        {cart.signInRequired && <button type="button" onClick={onLogin}>Sign in</button>}
        {cart.needsReload && !cart.signInRequired && !cart.pending && <button type="button" onClick={() => void cart.load()}>Reload cart</button>}
      </>}
    </div>;

  return <div className="customer-shopping customer-combo-detail" lang="en">
    <a className="customer-skip" href="#combo-main">Skip to bundle</a>
    <CustomerHeader query="" savedCount={0} savedOnly={false} cartCount={cart.count} openCart={onCart} onLogin={onLogin} onHome={onHome}
      showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="combo-main" className={`${containerClass} customer-combo-main`}>
      <button className="customer-combo-back" onClick={() => onStore(storeSlug)}><ArrowLeft size={17} /> Back to {home.data?.store.name ?? 'store'}</button>
      {home.loading && <p role="status" className="customer-loading">Loading bundle…</p>}
      {home.error && <div className="customer-notice" role="alert">We could not load this bundle. <button onClick={home.reload}>Try again</button></div>}
      {!home.loading && !home.error && !placement && <div className="customer-combo-unavailable"><PackageOpen size={35} /><h1>This bundle is no longer available</h1><p>The store may have changed its selection.</p><button onClick={() => onStore(storeSlug)}>Explore store <ArrowRight size={17} /></button></div>}
      {placement && <>
        <div className="customer-combo-heading"><span>SHOP TOGETHER · {home.data?.store.name}</span><h1>{title}</h1><p>{products.length} {products.length === 1 ? 'product' : 'products'} in this bundle</p></div>
        <div className="customer-combo-layout">
          <div className="customer-combo-gallery">{products.map(product => <button key={product.productId} className="customer-combo-gallery-item" onClick={() => openProduct(product.productId)} aria-label={`View ${product.name}`}>
            <span className="customer-combo-gallery-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<PackageOpen size={34} aria-hidden="true" />} /></span>
            <strong>{product.name}</strong>
          </button>)}</div>
          <div className="customer-combo-info">
            <span className="customer-combo-store">FROM {home.data?.store.name}</span>
            <h2>Products in this bundle</h2>
            <ul>{products.map(product => <li key={product.productId}><button onClick={() => openProduct(product.productId)}>{product.name}</button><span>{formatCustomerMoney(product.sellingPrice)}</span>{product.availability !== 'AVAILABLE' && <small>Out of Stock</small>}</li>)}</ul>
            <div className="customer-combo-total"><span>Bundle total</span><strong>{formatCustomerMoney(total)}</strong></div>
            <p className="customer-combo-stock">{available === 0 ? 'Out of Stock' : available === products.length ? 'All in stock' : `${available} of ${products.length} in stock`}</p>
            {bundleFeedback(placement)}
            <button className="customer-combo-add" disabled={!placement.bundleKey || available === 0 || cart.blocked || home.loading} onClick={() => {
              recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
              addBundle(placement);
            }}><ShoppingBag size={18} />{!placement.bundleKey ? 'Bundle unavailable' : available === 0 ? 'Out of Stock' : user ? 'Add bundle to cart' : 'Sign in to add bundle'}</button>
            <button className="customer-combo-store-button" onClick={() => onStore(storeSlug)}>Explore {home.data?.store.name} <ArrowRight size={17} /></button>
          </div>
        </div>
        {home.data && otherBundles.length > 0 && <section className="customer-combo-more" aria-labelledby="customer-combo-more-title">
          <div className="customer-combo-more-heading"><div><span>KEEP EXPLORING</span><h2 id="customer-combo-more-title">More bundles from this store</h2></div><button onClick={() => onStore(storeSlug)}>Explore store <ArrowRight size={17} /></button></div>
          <div className="customer-combo-list">{otherBundles.map(bundle => <CustomerComboCard key={bundle.blockNo} storeSlug={storeSlug} placement={bundle}
            user={user} blocked={cart.blocked || home.loading} onAdd={addBundle} onOpen={onBundle} onProduct={onProduct} feedback={bundleFeedback(bundle)} />)}</div>
        </section>}
      </>}
    </main>
  </div>;
}
