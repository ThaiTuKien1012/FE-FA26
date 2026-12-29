import { CustomerAmountRows } from './CustomerAmountRows';
import { useCallback, useRef } from 'react';
import { ArrowLeft, ArrowRight, ShoppingBag, Store } from 'lucide-react';
import { customerApi, isStoreSlug } from '../customer.api';
import { cartCheckoutBlocker, checkoutPaymentLabels } from '../customerCheckout';
import { customerCartPath } from '../customerRoutes';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerCartsOverview } from '../hooks/useCustomerCartsOverview';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { customerCartsItemCount, nonEmptyCustomerCarts } from '../customerCartOverview';
import { CustomerCheckoutReview } from './CustomerCheckoutReview';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartContents } from './CustomerCartContents';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerCartsSummary } from './CustomerCartsSummary';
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
  const shopperId = customer ? navigation.user?.id : null;
  const hasItems = Boolean(cart.cart?.items.length);
  const availability = useCustomerResource(useCallback(signal => valid && shopperId != null && hasItems
    ? customerApi.paymentMethods(storeSlug, signal) : Promise.resolve(undefined), [valid, shopperId, hasItems, storeSlug]));
  const checkoutBlocker = cart.pending ? undefined : cartCheckoutBlocker(cart.cart, cart.needsReload);
  const cartTotal = cart.cart ? money(cart.cart.subtotal) : cart.pending ? 'Loading…' : 'Unavailable';
  const refreshCart = () => {
    if (hasItems) availability.reload();
    return cart.load();
  };
  const overview = useCustomerCartsOverview(!valid && customer, customer ? navigation.user!.id : null);
  const activeCarts = nonEmptyCustomerCarts(overview.data);
  const openStoreCart = (slug: string) => {
    if (navigation.onCartForStore) navigation.onCartForStore(slug);
    else window.location.assign(customerCartPath(slug));
  };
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
    <CustomerHeader {...navigation} storeSlug={valid ? storeSlug : null} stores={stores.data ?? []} cartCount={valid ? cart.count : null} openCart={openQuickCart} />
    <main id="cart-main" className={`${containerClass} customer-cart-main${valid && customer && hasItems ? ' customer-cart-has-checkout' : ''}`}>
      <button type="button" onClick={() => valid ? navigation.onStore(storeSlug) : navigation.onHome()} className="customer-cart-back"><ArrowLeft size={17} />Continue shopping</button>

      {!valid ? <>
        <header className="customer-cart-hero customer-cart-hero-picker">
          <div><span className="customer-cart-eyebrow">YOUR CARTS</span><h1>Everything in your carts</h1><p>See all your picks here, grouped by store. Review and checkout each store separately.</p></div>
          <div className="customer-cart-hero-art" aria-hidden="true"><ShoppingBag size={100} strokeWidth={1.1} /></div>
        </header>
        <section className="customer-cart-store-section" aria-labelledby="cart-stores-title">
          <div className="customer-cart-section-heading"><div><span className="customer-cart-eyebrow">YOUR PICKS</span><h2 id="cart-stores-title">{activeCarts.length ? `Items from ${activeCarts.length} ${activeCarts.length === 1 ? 'store' : 'stores'}` : 'Your carts'}</h2></div>{activeCarts.length > 0 && <span>{customerCartsItemCount(activeCarts)} items</span>}</div>
          {!customer ? <div className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>Sign in to view your carts</h2><p>Your picks are saved to your account at each store.</p><button type="button" onClick={navigation.onLogin}>Sign in <ArrowRight size={18} /></button></div>
            : overview.loading ? <p role="status" className="customer-cart-state">Loading your carts…</p>
            : overview.error ? <div role="alert" className="customer-cart-state">We couldn't load your carts. <button type="button" onClick={overview.reload}>Try again</button></div>
            : activeCarts.length ? <CustomerCartsSummary carts={activeCarts} onOpenCart={openStoreCart} />
            : <div className="customer-cart-state"><p>Your carts are empty. Find something you like at a store.</p><button type="button" onClick={navigation.onHome}>Continue shopping</button></div>}
          {!!overview.data?.failedStores.length && <div role="alert" className="customer-cart-state">Some store carts could not be loaded. <button type="button" onClick={overview.reload}>Try again</button></div>}
        </section>
      </> : <>
        <header className="customer-cart-hero customer-cart-hero-selected">
          <div><span className="customer-cart-eyebrow">YOUR CART</span><h1>Shopping cart</h1><p>{selected ? `Your picks from ${selected.name}.` : 'Review the products you picked.'}</p></div>
          {selected && <div className="customer-cart-hero-store"><span><StoreImage src={selected.iconUrl} alt="" className="customer-cart-store-logo" fallback={<Store size={26} aria-hidden="true" />} /></span><strong>{selected.name}</strong></div>}
        </header>
        {!customer || cart.signInRequired ? <section className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>Sign in to view your cart</h2><p>Your cart is saved to your account for each store.</p><button type="button" onClick={navigation.onLogin}>Sign in <ArrowRight size={18} /></button></section>
        : <div className="customer-cart-layout"><section id="cart-items" className="customer-cart-items" aria-label="Items in your cart" tabIndex={-1}>
          <div className="customer-cart-items-heading"><div><span className="customer-cart-eyebrow">YOUR PICKS</span><h2>Items in your cart <span>{cart.cart ? cart.count : '—'}</span></h2></div><button type="button" onClick={() => void refreshCart()} disabled={cart.pending}>Refresh</button></div>
          <CustomerCartContents state={cart} onLogin={navigation.onLogin} showSubtotal={false} showSuggestions={false} onContinueShopping={() => navigation.onStore(storeSlug)} english />
        </section><aside className="customer-cart-summary" aria-label="Cart summary"><span className="customer-cart-eyebrow">SUMMARY</span><h2>Cart summary</h2>
          <p>{selected?.name ?? 'Your store'}</p><div><span>Items</span><strong>{cart.cart ? cart.count : '—'}</strong></div>
          <CustomerAmountRows subtotal={cart.cart?.subtotal} savings={cart.cart?.savings} />
          <div><span>Estimated total</span><strong className="customer-cart-subtotal">{cartTotal}</strong></div>
          <p className="customer-cart-summary-note">You’ll review the final price before placing your order.</p>
          {hasItems && <section className="customer-cart-payment-preview" aria-label="Available payment methods">
            <h3>Payment methods</h3>
            {availability.loading ? <p role="status">Checking payment methods…</p>
              : availability.data?.length ? <ul>{availability.data.map(method => <li key={method}>{checkoutPaymentLabels[method]}</li>)}</ul>
              : <p>Payment options will be confirmed at checkout.</p>}
          </section>}
          <div className={`customer-cart-checkout-area${hasItems ? ' customer-cart-checkout-bar' : ''}`}>
            {hasItems && <div className="customer-cart-mobile-total">
              <span>Estimated total</span><strong>{cartTotal}</strong>
            </div>}
            {checkoutBlocker && <p id="customer-cart-checkout-blocker" className="customer-cart-checkout-blocker">
              {checkoutBlocker}{' '}
              {cart.needsReload ? <button type="button" onClick={() => void refreshCart()}>Refresh cart</button>
                : hasItems && <a href="#cart-items">Review items</a>}
            </p>}
            <CustomerCheckoutReview key={storeSlug} store={storeSlug} onCartChanged={refreshCart} cartVersion={cart.cart?.version}
              available={!cart.blocked && !checkoutBlocker} blockerId={checkoutBlocker ? 'customer-cart-checkout-blocker' : undefined} />
          </div>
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
    {valid && <CustomerCartDialog user={navigation.user} dialogRef={cartDialog} storeName={selected?.name ?? 'Your store'} state={cart} onLogin={navigation.onLogin} onNavigateCart={navigation.onCartForStore} english />}
  </div>;
}
