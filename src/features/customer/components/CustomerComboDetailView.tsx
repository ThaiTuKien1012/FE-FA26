import { CustomerSurface } from './CustomerSurface';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleAlert, Package, PackageOpen, ShoppingBag } from 'lucide-react';
import { CustomerOfferDetails } from './CustomerOfferDetails';
import type { CustomerNavigation } from './CustomerStorefrontView';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerApi } from '../customer.api';
import { customerBundleOffer, customerBundlePrice, formatCustomerMoney } from '../customerMoney';
import { isCombo } from '../customerRecommendationPlacements';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerComboNotice } from './CustomerComboNotice';
import { CustomerHomeBundles } from './CustomerHomeBundles';
import { StoreImage } from './CustomerMedia';
import { comboTitle } from './CustomerPlacementModules';
import { containerClass } from './CustomerCommerce';
import '../customer-shopping.css';
import '../customer-combo.css';

type Props = CustomerNavigation & { storeSlug: string; blockNo: number; interactionSource?: InteractionSource; onProduct: OpenCustomerProduct; onBundle: OpenCustomerBundle };

export function CustomerComboDetailView({ storeSlug, blockNo, interactionSource, onProduct, onBundle, onStore, user, onLogin, onHome, onProfile, onLogout, onCart, onCartForStore }: Props) {
  const home = useCustomerResource(useCallback(signal => customerApi.home(storeSlug, signal), [storeSlug]));
  const cart = useCustomerCart(storeSlug, user);
  const cartDialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState<{ components?: NonNullable<typeof cart.components>; error?: string } | null>(null);
  useEffect(() => {
    if (cart.message === 'Cart updated.' && cart.components) setNotice({ components: cart.components });
  }, [cart.message, cart.components]);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 9000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  const openQuickCart = () => {
    if (user?.role !== 'End-Customer') { (onCart ?? onLogin)(); return; }
    void cart.load();
    if (!cartDialog.current?.open) cartDialog.current?.showModal();
  };
  const placement = home.data?.zones.find(zone => zone.name === 'BUNDLE')?.placements.find(item => item.blockNo === blockNo && isCombo(item));
  const otherBundles = home.data?.zones.flatMap(zone => zone.name === 'BUNDLE' ? zone.placements.filter(item => item.blockNo !== blockNo && isCombo(item)) : []) ?? [];
  const products = placement?.products ?? [];
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = placement ? customerBundlePrice(placement) : null;
  const title = comboTitle(products);
  const addCombo = () => {
    if (!user) { onLogin(); return; }
    setNotice(null);
    if (placement?.bundleKey) void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
      if (error) setNotice({ error: error.code === 'BUNDLE_UNAVAILABLE' ? 'This combo has changed. Explore the store and try again.'
        : error.code === 'BUNDLE_ADD_REJECTED' ? 'These items are unavailable right now. Please check the store.'
        : error.code === 'CART_VERSION_CONFLICT' ? 'Your cart changed. Review it before trying again.'
        : 'We couldn’t add this combo. Please try again or check your cart.' });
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

  return <CustomerSurface industry={home.data?.store.industry} className="customer-shopping customer-combo-detail">
    {notice && <CustomerComboNotice components={notice.components} error={notice.error} products={products} storeName={home.data?.store.name ?? 'this store'} onDismiss={() => setNotice(null)} onCart={() => { setNotice(null); (onCart ?? openQuickCart)(); }} />}
    <a className="customer-skip" href="#combo-main">Skip to combo</a>
    <CustomerHeader storeSlug={storeSlug} onStore={onStore} cartCount={cart.count} openCart={openQuickCart} onLogin={onLogin} onHome={onHome}
      user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="combo-main" className={`${containerClass} customer-combo-main`}>
      <button className="customer-combo-back" onClick={() => onStore(storeSlug)}><ArrowLeft size={17} /> Back to {home.data?.store.name ?? 'store'}</button>
      {home.loading && <p role="status" className="customer-loading">Loading your combo…</p>}
      {home.error && <div className="customer-notice" role="alert">We could not load this combo. <button onClick={home.reload}>Try again</button></div>}
      {!home.loading && !home.error && !placement && <div className="customer-combo-unavailable"><PackageOpen size={35} /><h1>This combo is no longer available</h1><p>The store may have changed its selection.</p><button onClick={() => onStore(storeSlug)}>Explore store <ArrowRight size={17} /></button></div>}
      {placement && <>
        <div className="customer-combo-heading"><span>SHOP TOGETHER · {home.data?.store.name}</span><h1>{title}</h1><p>{products.length} items picked to go well together.</p></div>
        <div className="customer-combo-layout">
          <div className="customer-combo-gallery">{products.map(product => <button key={product.productId} className="customer-combo-gallery-item" onClick={() => openProduct(product.productId)} aria-label={`View ${product.name}`}>
            <span className="customer-combo-gallery-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<Package size={28} aria-hidden="true" />} /></span>
            <strong>{product.name}</strong>
          </button>)}</div>
          <div className="customer-combo-info">
            <span className="customer-combo-store">FROM {home.data?.store.name}</span>
            <h2>Everything in this combo</h2>
            <ul>{products.map(product => <li key={product.productId}><button onClick={() => openProduct(product.productId)}>{product.availability === 'AVAILABLE' && '1 × '}{product.name}</button><span>{formatCustomerMoney(product.sellingPrice)}</span>{product.availability !== 'AVAILABLE' && <small>Out of stock</small>}</li>)}</ul>
            <div className="customer-combo-total"><span>Combined price</span><strong>{formatCustomerMoney(total)}</strong></div>
            <CustomerOfferDetails offer={customerBundleOffer(placement)} />
            <p className="customer-combo-stock">{available === products.length ? 'All items available' : `${available} of ${products.length} items available`}</p>
            {cart.needsReload && <div className="customer-combo-cart-reload" role="alert"><CircleAlert size={18} aria-hidden="true" /><span>{cart.signInRequired ? 'Sign in to continue.' : 'Refresh your cart before adding this combo.'}</span><button type="button" onClick={cart.signInRequired ? onLogin : () => void cart.load()}>{cart.signInRequired ? 'Sign in' : 'Refresh cart'}</button></div>}
            <button className="customer-combo-add" disabled={!placement.bundleKey || available === 0 || cart.blocked} onClick={() => { recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source); addCombo(); }}><ShoppingBag size={18} />{!placement.bundleKey ? 'Combo unavailable' : available === 0 ? 'Out of stock' : user ? 'Add combo to cart' : 'Sign in to add combo'}</button>
            <button className="customer-combo-store-button" onClick={() => onStore(storeSlug)}>Explore {home.data?.store.name} <ArrowRight size={17} /></button>
          </div>
        </div>
        {home.data && otherBundles.length > 0 && <section className="customer-combo-more" aria-labelledby="customer-combo-more-title">
          <div className="customer-combo-more-heading"><div><span>KEEP EXPLORING</span><h2 id="customer-combo-more-title">More combos from this store</h2></div><button onClick={() => onStore(storeSlug)}>Explore store <ArrowRight size={17} /></button></div>
          <CustomerHomeBundles storeCart={cart} user={user} loading={home.loading} onLogin={onLogin} onReload={home.reload} bundles={[{ store: home.data.store, home: { ...home.data, zones: [{ name: 'BUNDLE', placements: otherBundles }] } }]}
            onBundle={(_, nextBlockNo, source) => onBundle(nextBlockNo, source)} onProduct={(_, productId, source) => onProduct(productId, source)} />
        </section>}
      </>}
    </main>
    <CustomerCartDialog user={user} dialogRef={cartDialog} storeName={home.data?.store.name ?? cart.cart?.store.name ?? 'Your store'} state={cart} onLogin={onLogin} onFullCart={onCart} onNavigateCart={onCartForStore} english />
  </CustomerSurface>;
}
