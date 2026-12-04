import { useCallback } from 'react';
import { ArrowLeft, ArrowRight, ShoppingBag, Store } from 'lucide-react';
import { customerApi, isStoreSlug } from '../customer.api';
import { customerCartPath } from '../customerRoutes';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerCheckoutReview } from './CustomerCheckoutReview';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartContents } from './CustomerCartContents';
import { containerClass } from './CustomerCommerce';
import { StoreImage, StoreMessage, type CustomerNavigation } from './CustomerStorefrontView';
import { formatCustomerMoney as money } from '../customerMoney';
import { cartCrossSell, cartFbtSuggestion } from '../customerRecommendationPlacements';
import type { OpenCustomerProduct } from '../customerInteractions';
import type { StoreProduct } from '../customer.types';
import { CustomerSuggestionItem, CustomerSuggestionRail } from './CustomerPlacementModules';

export function CustomerCartView({ storeSlug, onProduct, ...navigation }: CustomerNavigation & { storeSlug: string | null; onProduct: OpenCustomerProduct }) {
  const stores = useCustomerResource(customerApi.stores);
  const valid = isStoreSlug(storeSlug);
  const cart = useCustomerCart(valid ? storeSlug : '', navigation.user);
  const selected = stores.data?.find(store => store.storeSlug === storeSlug) ?? cart.cart?.store;
  const customer = navigation.user?.role === 'End-Customer';
  // Suggestions read the same public home as the Store page (active Layout B placements only).
  const home = useCustomerResource(useCallback((signal: AbortSignal) => valid && customer ? customerApi.home(storeSlug!, signal) : Promise.resolve(undefined), [valid, customer, storeSlug]));
  const cartIds = cart.cart?.items.map(line => line.productId) ?? [];
  const crossSell = cart.cart ? cartCrossSell(home.data, cartIds) : [];
  const fbt = cart.cart ? cartFbtSuggestion(home.data, cartIds, crossSell.map(({ product }) => product.productId)) : null;
  const addSuggestion = (product: StoreProduct) => { void cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 }); };
  return <div className="customer-shopping customer-cart bg-[#f7f9f7]" lang="en">
    <div className="bg-white"><CustomerHeader {...navigation} query="" savedCount={0} savedOnly={false} cartCount={valid ? cart.count : null} openCart={navigation.onCart} showSignInLabel /></div>
    <main className={`${containerClass} py-7 pb-16`}>
      <button onClick={() => valid ? navigation.onStore(storeSlug) : navigation.onHome()} className="mb-6 flex items-center gap-2 text-sm text-[#088178]"><ArrowLeft size={16} />Continue shopping</button>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div><p className="mb-2 text-xs font-semibold uppercase tracking-widest text-[#088178]">Your shopping</p><h1 className="text-3xl font-semibold tracking-tight">Shopping Cart</h1><p className="mt-2 text-sm text-[#65796d]">Each store has its own cart.</p></div>
        {selected && <div className="flex items-center gap-3 rounded-xl border border-[#e2ebe5] bg-white px-4 py-3">
          <StoreImage key={selected.iconUrl} src={selected.iconUrl} alt="" className="size-9 rounded-lg object-cover" fallback={<Store size={24} className="text-[#088178]" />} /><span className="font-semibold">{selected.name}</span>
        </div>}
      </div>
      {!valid ? <section className="rounded-2xl border border-[#e2ebe5] bg-white p-6"><h2 className="mb-4 text-lg font-semibold">Choose a store to view your cart</h2>
        {stores.loading && <p role="status">Loading stores…</p>}
        {stores.error && <StoreMessage text={stores.error.message} retry={stores.reload} />}
        {stores.data?.length === 0 && <p role="status">No stores are open right now.</p>}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{stores.data?.map(store => <a href={customerCartPath(store.storeSlug)} key={store.storeSlug} className="flex items-center gap-3 rounded-xl border border-[#e2ebe5] p-4 hover:bg-[#edf7f1]"><Store size={20} className="text-[#088178]" /><span>{store.name}</span><ArrowRight size={16} className="ml-auto" /></a>)}</div>
      </section> : !customer ? <section className="grid justify-items-center gap-4 rounded-2xl border border-[#e2ebe5] bg-white px-6 py-12 text-center">
        <ShoppingBag size={40} className="text-[#088178]" /><h2 className="text-xl font-semibold">Sign in to view your cart</h2><p className="text-sm text-[#65796d]">Your cart is saved for your account and store.</p><button onClick={navigation.onLogin} className="rounded-full bg-[#088178] px-6 py-3 text-sm font-semibold text-white">Sign in</button>
      </section> : <div className="customer-cart-layout"><section className="rounded-2xl border border-[#e2ebe5] bg-white p-6 max-[580px]:p-4" aria-label="Products in your cart">
        <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Products ({cart.count})</h2><button onClick={() => void cart.load()} disabled={cart.pending} className="rounded-lg border border-[#e2ebe5] px-3 py-2 text-sm text-[#088178] disabled:opacity-40">Refresh</button></div>
        <CustomerCartContents state={cart} onLogin={navigation.onLogin} showSubtotal={false} showSuggestions={false} />
      </section><aside className="customer-cart-summary" aria-label="Cart summary"><span className="customer-eyebrow">YOUR CART</span><h2>Cart summary</h2>
        <p>{selected?.name}</p><div><span>Product quantity</span><strong>{cart.cart ? cart.count : '—'}</strong></div>
        <div><span>Subtotal</span><strong className="customer-cart-subtotal">{cart.cart ? money(cart.cart.subtotal) : cart.pending ? 'Loading…' : 'Unavailable'}</strong></div>
        <p className="customer-empty-note">Current prices and quantities for this store.</p>
        <CustomerCheckoutReview key={storeSlug} store={storeSlug}
          available={!cart.pending && Boolean(cart.cart?.items.length) && cart.cart?.subtotal != null} />
        <button className="customer-button" onClick={() => navigation.onStore(storeSlug)}>Continue shopping<ArrowRight size={16} /></button>
      </aside>
      {(crossSell.length > 0 || fbt) && <div className="customer-cart-suggestions" data-module="CART_SUGGESTIONS">
        <CustomerSuggestionRail id="cart-cross-sell-title" title="You May Also Need" storeSlug={storeSlug!} products={crossSell} user={navigation.user}
          blocked={cart.blocked} onAdd={addSuggestion} onProduct={onProduct} />
        {fbt && <section className="customer-cart-fbt" aria-labelledby="cart-fbt-title" lang="en">
          <h2 id="cart-fbt-title">Frequently Bought Together with {fbt.trigger.name}</h2>
          <CustomerSuggestionItem compact storeSlug={storeSlug!} product={fbt.product} placement={fbt.placement} user={navigation.user} blocked={cart.blocked} onAdd={addSuggestion} onProduct={onProduct} />
        </section>}
      </div>}
      </div>}
    </main>
  </div>;
}
