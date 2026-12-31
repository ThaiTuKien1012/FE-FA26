import { CustomerSurface } from './CustomerSurface';
import { OtherShelves } from './CustomerShelves';
import { CustomerAmountRows } from './CustomerAmountRows';
import { useCallback, useRef } from 'react';
import { ArrowLeft, ArrowRight, ShoppingBag } from 'lucide-react';
import { customerApi, isStoreSlug } from '../customer.api';
import { cartCheckoutBlocker, checkoutPaymentLabels } from '../customerCheckout';
import { customerCartPath } from '../customerRoutes';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerCartsOverview } from '../hooks/useCustomerCartsOverview';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { useHeld } from '../hooks/useHeld';
import { customerCartsItemCount, nonEmptyCustomerCarts } from '../customerCartOverview';
import { CustomerCheckoutReview } from './CustomerCheckoutReview';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartContents } from './CustomerCartContents';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerCartsSummary } from './CustomerCartsSummary';
import { containerClass } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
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
  // While a cart that is already on screen is being updated, the summary stays as it is until the answer.
  const updating = cart.pending && cart.cart !== null;
  const needsReload = useHeld(cart.needsReload, updating);
  // A loaded cart with nothing in it shows one empty state instead of an empty list and a zero summary.
  const emptyCart = cart.cart?.items.length === 0 && !needsReload;
  const availability = useCustomerResource(useCallback(signal => valid && shopperId != null && hasItems
    ? customerApi.paymentMethods(storeSlug, signal) : Promise.resolve(undefined), [valid, shopperId, hasItems, storeSlug]));
  const checkoutBlocker = useHeld(cart.pending ? undefined : cartCheckoutBlocker(cart.cart, cart.needsReload), updating);
  const blocked = updating ? needsReload : cart.blocked;
  const cartTotal = cart.cart ? money(cart.cart.subtotal) : cart.pending ? 'Loading…' : 'Unavailable';
  const refreshCart = () => {
    if (hasItems) availability.reload();
    return cart.load();
  };
  const pressRefresh = () => { if (!cart.pending) void refreshCart(); };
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
  const addSuggestion = (product: StoreProduct) => cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 }).then(error => !error);
  const cartDialog = useRef<HTMLDialogElement>(null);
  const openQuickCart = () => {
    if (!valid) { document.getElementById('cart-stores-title')?.scrollIntoView({ behavior: 'smooth' }); return; }
    if (!customer) { navigation.onLogin(); return; }
    void cart.load();
    if (!cartDialog.current?.open) cartDialog.current?.showModal();
  };

  return <CustomerSurface industry={selected?.industry} className="customer-shopping customer-cart">
    <a className="customer-skip" href="#cart-main">Skip to cart</a>
    <CustomerHeader {...navigation} storeSlug={valid ? storeSlug : null} stores={stores.data ?? []} cartCount={valid ? cart.count : null} openCart={openQuickCart} />
    <main id="cart-main" className={`${containerClass} customer-cart-main${valid && customer && hasItems ? ' customer-cart-has-checkout' : ''}`}>
      {(!valid || !customer || cart.signInRequired) && <button type="button" onClick={() => valid ? navigation.onStore(storeSlug) : navigation.onHome()} className="customer-cart-back"><ArrowLeft size={17} />Continue shopping</button>}

      {!valid ? <>
        <h1 className="customer-cart-title" id="cart-stores-title">Everything in your carts</h1>
        <section className="customer-cart-store-section" aria-labelledby="cart-stores-title">
          {activeCarts.length > 0 && <p className="customer-cart-count">{customerCartsItemCount(activeCarts)} {customerCartsItemCount(activeCarts) === 1 ? 'item' : 'items'} from {activeCarts.length} {activeCarts.length === 1 ? 'store' : 'stores'}</p>}
          {!customer ? <div className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>Sign in to view your carts</h2><p>Your picks are saved to your account at each store.</p><button type="button" onClick={navigation.onLogin}>Sign in <ArrowRight size={18} /></button></div>
            : overview.loading ? <p role="status" className="customer-cart-state">Loading your carts…</p>
            : overview.error ? <div role="alert" className="customer-cart-state">We couldn't load your carts. <button type="button" onClick={overview.reload}>Try again</button></div>
            : activeCarts.length ? <CustomerCartsSummary carts={activeCarts} onOpenCart={openStoreCart} />
            : <div className="customer-cart-empty"><span><ShoppingBag size={24} strokeWidth={1.6} aria-hidden="true" /></span><h3>Your carts are empty.</h3><button type="button" onClick={navigation.onHome}>Continue shopping</button></div>}
          {!!overview.data?.failedStores.length && <div role="alert" className="customer-cart-state">Some store carts could not be loaded. <button type="button" onClick={overview.reload}>Try again</button></div>}
        </section>
      </> : <>
        <h1 className="customer-cart-title">Shopping cart</h1>
        {!customer || cart.signInRequired ? <section className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>Sign in to view your cart</h2><p>Your cart is saved to your account for each store.</p><button type="button" onClick={navigation.onLogin}>Sign in <ArrowRight size={18} /></button></section>
        : <div className="customer-cart-layout"><section id="cart-items" className="customer-cart-items" aria-label="Items in your cart" tabIndex={-1}>
          <div className="customer-cart-items-heading" hidden={emptyCart}><div><h2>Items in your cart <span>{cart.cart ? cart.count : '—'}</span></h2></div><button type="button" onClick={pressRefresh} disabled={cart.pending && !updating} aria-disabled={updating || undefined}>Refresh</button></div>
          <CustomerCartContents state={cart} onLogin={navigation.onLogin} showSubtotal={false} showSuggestions={false} onContinueShopping={() => navigation.onStore(storeSlug)} english />
        </section><aside className="customer-cart-summary" aria-label="Cart summary" hidden={emptyCart}><h2>Cart summary</h2>
          <p>{selected?.name ?? 'Your store'}</p><div><span>Items</span><strong>{cart.cart ? cart.count : '—'}</strong></div>
          <CustomerAmountRows subtotal={cart.cart?.subtotal} savings={cart.cart?.savings} />
          <div><span>Estimated total</span><strong className="customer-cart-subtotal">{cartTotal}</strong></div>
          <p className="customer-cart-summary-note">You’ll review the final price before placing your order.</p>
          {hasItems && <section className="customer-cart-payment-preview" aria-label="Available payment methods">
            <h3>Payment methods</h3>
            {availability.loading && !availability.data ? <p role="status">Checking payment methods…</p>
              : availability.data?.length ? <ul>{availability.data.map(method => <li key={method}>{checkoutPaymentLabels[method]}</li>)}</ul>
              : <p>Payment options will be confirmed at checkout.</p>}
          </section>}
          <div className={`customer-cart-checkout-area${hasItems ? ' customer-cart-checkout-bar' : ''}`}>
            {hasItems && <div className="customer-cart-mobile-total">
              <span>Estimated total</span><strong>{cartTotal}</strong>
            </div>}
            {checkoutBlocker && <p id="customer-cart-checkout-blocker" className="customer-cart-checkout-blocker">
              {checkoutBlocker}{' '}
              {needsReload ? <button type="button" onClick={pressRefresh} aria-disabled={updating || undefined}>Refresh cart</button>
                : hasItems && <a href="#cart-items">Review items</a>}
            </p>}
            <CustomerCheckoutReview key={`${shopperId}:${storeSlug}`} account={navigation.user!} store={storeSlug} onCartChanged={refreshCart} cartVersion={cart.cart?.version}
              available={!cart.blocked && !checkoutBlocker} busy={updating} blockerId={checkoutBlocker ? 'customer-cart-checkout-blocker' : undefined} />
          </div>
          <button type="button" className="customer-cart-continue" onClick={() => navigation.onStore(storeSlug)}>Continue shopping</button>
        </aside>{(crossSell.length > 0 || fbt) && <div className="customer-cart-suggestions" data-module="CART_SUGGESTIONS">
          <CustomerSuggestionRail id="cart-cross-sell-title" title="You May Also Need" storeSlug={storeSlug} products={crossSell} user={navigation.user}
            blocked={blocked} busy={updating} onAdd={addSuggestion} onProduct={onProduct} />
          {fbt && <section className="customer-cart-fbt" aria-labelledby="cart-fbt-title">
            <h2 id="cart-fbt-title">Frequently Bought Together with {fbt.trigger.name}</h2>
            <CustomerSuggestionItem compact storeSlug={storeSlug} product={fbt.product} placement={fbt.placement} user={navigation.user} blocked={blocked} busy={updating} onAdd={addSuggestion} onProduct={onProduct} />
          </section>}
        </div>}</div>}
      </>}
      {valid && customer && hasItems && !cart.signInRequired && <OtherShelves key={`${shopperId}:${storeSlug}`}
        slug={storeSlug} page="cart" signedIn version={cart.cart?.version} blocked={cart.blocked}
        loading={home.loading} loaded={!!home.data} active={!!home.data?.campaignName} items={cart.cart?.items ?? []}
        placed={[...crossSell.map(p => p.product.productId), ...(fbt ? [fbt.product.productId] : [])]}
        onProduct={onProduct} onAdd={addSuggestion} />}
    </main>
    {valid && <CustomerCartDialog user={navigation.user} dialogRef={cartDialog} storeName={selected?.name ?? 'Your store'} state={cart} onLogin={navigation.onLogin} onNavigateCart={navigation.onCartForStore} english />}
  </CustomerSurface>;
}
