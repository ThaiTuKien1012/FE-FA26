import { useTranslate } from '../../../i18n/LanguageProvider';
import { CustomerSurface } from './CustomerSurface';
import { OtherShelves } from './CustomerShelves';
import { CustomerAmountRows } from './CustomerAmountRows';
import { useCallback, useRef } from 'react';
import { ArrowLeft, ArrowRight, ShoppingBag } from 'lucide-react';
import { customerApi, isStoreSlug } from '../customer.api';
import { cartCheckoutBlocker } from '../customerCheckout';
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
import type { CustomerNavigation } from '../customerNavigation';
import { useCustomerMoney } from '../customerMoney';
import { cartCrossSell, cartFbtSuggestion } from '../customerRecommendationPlacements';
import type { OpenCustomerProduct } from '../customerInteractions';
import type { StoreProduct } from '../customer.types';
import { CustomerSuggestionItem, CustomerSuggestionRail } from './CustomerPlacementModules';
import '../customer-shopping.css';
import '../customer-cart.css';

export function CustomerCartView({ storeSlug, onProduct, ...navigation }: CustomerNavigation & { storeSlug: string | null; onProduct: OpenCustomerProduct }) {
  const t = useTranslate();
  const money = useCustomerMoney();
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
  const shownCart = useHeld(cart.cart, updating);
  const checkoutBlocker = cart.pending && !updating ? undefined : cartCheckoutBlocker(shownCart, needsReload);
  const blocked = updating ? needsReload : cart.blocked;
  const cartTotal = cart.cart ? money(cart.cart.subtotal) : t(cart.pending ? 'common.loading' : 'common.unavailable');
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
    <a className="customer-skip" href="#cart-main">{t('cart.skip')}</a>
    <CustomerHeader {...navigation} storeSlug={valid ? storeSlug : null} stores={stores.data ?? []} cartCount={valid ? cart.count : null} openCart={openQuickCart} />
    <main id="cart-main" className={`${containerClass} customer-cart-main${valid && customer && hasItems ? ' customer-cart-has-checkout' : ''}`}>
      {(!valid || !customer || cart.signInRequired) && <button type="button" onClick={() => valid ? navigation.onStore(storeSlug) : navigation.onHome()} className="customer-cart-back"><ArrowLeft size={17} />{t('common.continueShopping')}</button>}

      {!valid ? <>
        <h1 className="customer-cart-title" id="cart-stores-title">{t('cart.allTitle')}</h1>
        <section className="customer-cart-store-section" aria-labelledby="cart-stores-title">
          {activeCarts.length > 0 && <p className="customer-cart-count">{t('cart.allCount', { items: t('common.itemCount', { count: customerCartsItemCount(activeCarts) }), stores: t('common.storeCount', { count: activeCarts.length }) })}</p>}
          {!customer ? <div className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>{t('cart.signInAll')}</h2><p>{t('cart.signInAllHint')}</p><button type="button" onClick={navigation.onLogin}>{t('common.signIn')} <ArrowRight size={18} /></button></div>
            : overview.loading ? <p role="status" className="customer-cart-state">{t('cart.loadingAll')}</p>
            : overview.error ? <div role="alert" className="customer-cart-state">{t('cart.failedAll')} <button type="button" onClick={overview.reload}>{t('common.tryAgain')}</button></div>
            : activeCarts.length ? <CustomerCartsSummary carts={activeCarts} onOpenCart={openStoreCart} />
            : <div className="customer-cart-empty"><span><ShoppingBag size={24} strokeWidth={1.6} aria-hidden="true" /></span><h3>{t('cart.emptyAll')}</h3><button type="button" onClick={navigation.onHome}>{t('common.continueShopping')}</button></div>}
          {!!overview.data?.failedStores.length && <div role="alert" className="customer-cart-state">{t('cart.failedSome')} <button type="button" onClick={overview.reload}>{t('common.tryAgain')}</button></div>}
        </section>
      </> : <>
        <h1 className="customer-cart-title">{t('cart.title')}</h1>
        {!customer || cart.signInRequired ? <section className="customer-cart-signin"><span className="customer-cart-signin-icon"><ShoppingBag size={42} strokeWidth={1.5} /></span><h2>{t('cart.signIn')}</h2><p>{t('cart.signInHint')}</p><button type="button" onClick={navigation.onLogin}>{t('common.signIn')} <ArrowRight size={18} /></button></section>
        : <div className="customer-cart-layout"><section id="cart-items" className="customer-cart-items" aria-label={t('cart.items')} tabIndex={-1}>
          <div className="customer-cart-items-heading" hidden={emptyCart}><div><h2>{t('cart.items')} <span>{cart.cart ? cart.count : '—'}</span></h2></div><button type="button" onClick={pressRefresh} disabled={cart.pending && !updating} aria-disabled={updating || undefined}>{t('common.refresh')}</button></div>
          <CustomerCartContents state={cart} onLogin={navigation.onLogin} showSubtotal={false} showSuggestions={false} onContinueShopping={() => navigation.onStore(storeSlug)} />
        </section><aside className="customer-cart-summary" aria-label={t('cart.summary')} hidden={emptyCart}><h2>{t('cart.summary')}</h2>
          <p>{selected?.name ?? t('common.yourStore')}</p><div><span>{t('cart.itemsLabel')}</span><strong>{cart.cart ? cart.count : '—'}</strong></div>
          <CustomerAmountRows subtotal={cart.cart?.subtotal} savings={cart.cart?.savings} />
          <div><span>{t('cart.estimated')}</span><strong className="customer-cart-subtotal">{cartTotal}</strong></div>
          <p className="customer-cart-summary-note">{t('cart.finalPrice')}</p>
          {hasItems && <section className="customer-cart-payment-preview" aria-label={t('cart.availableMethods')}>
            <h3>{t('cart.methods')}</h3>
            {availability.loading && !availability.data ? <p role="status">{t('cart.checkingMethods')}</p>
              : availability.data?.length ? <ul>{availability.data.map(method => <li key={method}>{t(`method.${method}`)}</li>)}</ul>
              : <p>{t('cart.methodsLater')}</p>}
          </section>}
          <div className={`customer-cart-checkout-area${hasItems ? ' customer-cart-checkout-bar' : ''}`}>
            {hasItems && <div className="customer-cart-mobile-total">
              <span>{t('cart.estimated')}</span><strong>{cartTotal}</strong>
            </div>}
            {checkoutBlocker && <p id="customer-cart-checkout-blocker" className="customer-cart-checkout-blocker">
              {t.of(checkoutBlocker)}{' '}
              {needsReload ? <button type="button" onClick={pressRefresh} aria-disabled={updating || undefined}>{t('cart.refresh')}</button>
                : hasItems && <a href="#cart-items">{t('cart.review')}</a>}
            </p>}
            <CustomerCheckoutReview key={`${shopperId}:${storeSlug}`} account={navigation.user!} store={storeSlug} onCartChanged={refreshCart} cartVersion={cart.cart?.version}
              available={!cart.blocked && !checkoutBlocker} busy={updating} blockerId={checkoutBlocker ? 'customer-cart-checkout-blocker' : undefined} />
          </div>
          <button type="button" className="customer-cart-continue" onClick={() => navigation.onStore(storeSlug)}>{t('common.continueShopping')}</button>
        </aside>{(crossSell.length > 0 || fbt) && <div className="customer-cart-suggestions" data-module="CART_SUGGESTIONS">
          <CustomerSuggestionRail id="cart-cross-sell-title" title={t('row.alsoNeed')} storeSlug={storeSlug} products={crossSell} user={navigation.user}
            blocked={blocked} busy={updating} onAdd={addSuggestion} onProduct={onProduct} />
          {fbt && <section className="customer-cart-fbt" aria-labelledby="cart-fbt-title">
            <h2 id="cart-fbt-title">{t('row.fbtWith', { name: fbt.trigger.name })}</h2>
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
    {valid && <CustomerCartDialog user={navigation.user} dialogRef={cartDialog} storeName={selected?.name ?? t('common.yourStore')} state={cart} onLogin={navigation.onLogin} onNavigateCart={navigation.onCartForStore} />}
  </CustomerSurface>;
}
