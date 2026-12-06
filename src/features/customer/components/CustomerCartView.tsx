import { useCallback, useRef } from 'react';
import { ArrowLeft, ArrowRight, ShoppingBag, Store } from 'lucide-react';
import { customerApi, isStoreSlug } from '../customer.api';
import { customerCartPath } from '../customerRoutes';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerCheckoutReview } from './CustomerCheckoutReview';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartContents } from './CustomerCartContents';
import { CustomerCartDialog } from './CustomerCartDialog';
import { containerClass } from './CustomerCommerce';
import { StoreImage, type CustomerNavigation } from './CustomerStorefrontView';
import { formatCustomerMoney as money } from '../customerMoney';
import { cartCrossSell, cartFbtSuggestion } from '../customerRecommendationPlacements';
import type { OpenCustomerProduct } from '../customerInteractions';
import type { StoreProduct } from '../customer.types';
import { CustomerSuggestionItem, CustomerSuggestionRail } from './CustomerPlacementModules';
import '../customer-shopping.css';
import '../customer-cart.css';

export function CustomerCartView({ storeSlug, onProduct, ...navigation }: CustomerNavigation & { storeSlug: string | null; onProduct: OpenCustomerProduct }) {
  const stores = useCustomerResource(customerApi.stores);
  const valid = isStoreSlug(storeSlug);
  const cart = useCustomerCart(valid ? storeSlug : '', navigation.user);
  const selected = stores.data?.find(store => store.storeSlug === storeSlug) ?? cart.cart?.store;
  const customer = navigation.user?.role === 'End-Customer';
  const home = useCustomerResource(useCallback((signal: AbortSignal) => valid && customer ? customerApi.home(storeSlug!, signal) : Promise.resolve(undefined), [valid, customer, storeSlug]));
  const cartIds = cart.cart?.items.map(line => line.productId) ?? [];
  const crossSell = cart.cart ? cartCrossSell(home.data, cartIds) : [];
  const fbt = cart.cart ? cartFbtSuggestion(home.data, cartIds, crossSell.map(({ product }) => product.productId)) : null;
  const addSuggestion = (product: StoreProduct) => { void cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 }); };
  const cartDialog = useRef<HTMLDialogElement>(null);
  const openQuickCart = () => {
    if (!valid) { document.getElementById('cart-stores-title')?.scrollIntoView({ behavior: 'smooth' }); return; }
    if (!customer) { navigation.onLogin(); return; }
    void cart.load();
    if (!cartDialog.current?.open) cartDialog.current?.showModal();
  };

  return <div className="customer-shopping customer-cart" lang="en">
    <a className="customer-skip" href="#cart-main">Skip to cart</a>
    <CustomerHeader {...navigation} query="" savedCount={0} savedOnly={false} cartCount={valid ? cart.count : null} openCart={openQuickCart} showSignInLabel english />
    <main id="cart-main" className={`${containerClass} customer-cart-main`}>
      <button type="button" onClick={() => valid ? navigation.onStore(storeSlug) : navigation.onHome()} className="customer-cart-back"><ArrowLeft size={17} />Continue shopping</button>

      {!valid ? <>
        <header className="customer-cart-hero customer-cart-hero-picker">
          <div><span className="customer-cart-eyebrow">YOUR CART</span><h1>Choose a store<br />to view your cart</h1><p>Each store has its own cart. Choose where you shopped to continue.</p></div>
          <div className="customer-cart-hero-art" aria-hidden="true"><ShoppingBag size={100} strokeWidth={1.1} /></div>
        </header>
        <section className="customer-cart-store-section" aria-labelledby="cart-stores-title">
          <div className="customer-cart-section-heading"><div><span className="customer-cart-eyebrow">STORES</span><h2 id="cart-stores-title">Which cart would you like to see?</h2></div><span>Select a store below</span></div>
          {stores.loading && <p role="status" className="customer-cart-state">Loading stores…</p>}
          {stores.error && <div role="alert" className="customer-cart-state">We couldn't load the stores. <button type="button" onClick={stores.reload}>Try again</button></div>}
          {stores.data?.length === 0 && <p role="status" className="customer-cart-state">No stores are open right now. Please check back later.</p>}
          <div className="customer-cart-store-grid">{stores.data?.map(store => <a href={customerCartPath(store.storeSlug)} key={store.storeSlug} className="customer-cart-store-card">
            <div className="customer-cart-store-cover"><StoreImage src={store.bannerUrl} alt="" className="customer-cart-store-banner" fallback={<Store size={44} aria-hidden="true" />} /></div>
            <div className="customer-cart-store-details"><span className="customer-cart-store-icon"><StoreImage src={store.iconUrl} alt="" className="customer-cart-store-logo" fallback={<Store size={22} aria-hidden="true" />} /></span><div><strong>{store.name}</strong><span>View cart</span></div><ArrowRight size={21} aria-hidden="true" /></div>
          </a>)}</div>
        </section>
      </> : <>
        <header className="customer-cart-hero customer-cart-hero-selected">
          <div><span className="customer-cart-eyebrow">YOUR CART</span><h1>Shopping cart</h1><p>{selected ? `Your picks from ${selected.name}.` : 'Review the products you picked.'}</p></div>
          {selected && <div className="customer-cart-hero-store"><span><StoreImage src={selected.iconUrl} alt="" className="customer-cart-store-logo" fallback={<Store size={26} aria-hidden="true" />} /></span><strong>{selected.name}</strong></div>}
        </header>
        {!customer ? <section className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>Sign in to view your cart</h2><p>Your cart is saved to your account for each store.</p><button type="button" onClick={navigation.onLogin}>Sign in <ArrowRight size={18} /></button></section>
        : <div className="customer-cart-layout"><section className="customer-cart-items" aria-label="Items in your cart">
          <div className="customer-cart-items-heading"><div><span className="customer-cart-eyebrow">YOUR PICKS</span><h2>Items in your cart <span>{cart.cart ? cart.count : '—'}</span></h2></div><button type="button" onClick={() => void cart.load()} disabled={cart.pending}>Refresh</button></div>
          <CustomerCartContents state={cart} onLogin={navigation.onLogin} showSubtotal={false} showSuggestions={false} onContinueShopping={() => navigation.onStore(storeSlug)} english />
        </section><aside className="customer-cart-summary" aria-label="Cart summary"><span className="customer-cart-eyebrow">SUMMARY</span><h2>Cart summary</h2>
          <p>{selected?.name ?? 'Your store'}</p><div><span>Items</span><strong>{cart.cart ? cart.count : '—'}</strong></div>
          <div><span>Subtotal</span><strong className="customer-cart-subtotal">{cart.cart ? money(cart.cart.subtotal) : cart.pending ? 'Loading…' : 'Unavailable'}</strong></div>
          <p className="customer-cart-summary-note">Prices reflect the current cart at this store.</p>
          <CustomerCheckoutReview key={storeSlug} store={storeSlug} available={!cart.pending && Boolean(cart.cart?.items.length) && cart.cart?.subtotal != null} />
          <button type="button" className="customer-cart-continue" onClick={() => navigation.onStore(storeSlug)}>Continue shopping <ArrowRight size={18} /></button>
        </aside>{(crossSell.length > 0 || fbt) && <div className="customer-cart-suggestions" data-module="CART_SUGGESTIONS">
          <CustomerSuggestionRail id="cart-cross-sell-title" title="You May Also Need" storeSlug={storeSlug} products={crossSell} user={navigation.user}
            blocked={cart.blocked} onAdd={addSuggestion} onProduct={onProduct} />
          {fbt && <section className="customer-cart-fbt" aria-labelledby="cart-fbt-title">
            <h2 id="cart-fbt-title">Frequently Bought Together with {fbt.trigger.name}</h2>
            <CustomerSuggestionItem compact storeSlug={storeSlug} product={fbt.product} placement={fbt.placement} user={navigation.user} blocked={cart.blocked} onAdd={addSuggestion} onProduct={onProduct} />
          </section>}
        </div>}</div>}
      </>}
    </main>
    {valid && <CustomerCartDialog user={navigation.user} dialogRef={cartDialog} storeName={selected?.name ?? 'Your store'} state={cart} onLogin={navigation.onLogin} english />}
  </div>;
}
