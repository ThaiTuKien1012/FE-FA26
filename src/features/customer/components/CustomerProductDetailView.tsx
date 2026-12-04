import { useCallback, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, Minus, Plus, ShoppingCart, Store } from 'lucide-react';
import { CustomerApiError, customerApi, isStoreSlug } from '../customer.api';
import { productCombos, productCrossSell, productFbt } from '../customerRecommendationPlacements';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import type { Placement } from '../customer.types';
import { customerPath } from '../customerRoutes';
import { CustomerBundleResult, CustomerComboCard } from './CustomerPlacementModules';
import '../customer-recommendations.css';
import { customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import { unitLabel } from '../data/customerLocale';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { useSavedCustomerProducts } from '../hooks/useSavedCustomerProducts';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerHeader } from './CustomerHeader';
import { CustomerRecommendations } from './CustomerRecommendations';

import { CustomerRefreshButton } from './CustomerRefreshButton';
import { ProductImage } from './CustomerMedia';
import { containerClass, ProductCard, SectionHeading } from './CustomerCommerce';
import { type CustomerNavigation, StoreMessage } from './CustomerStorefrontView';

interface Props extends CustomerNavigation {
  storeSlug: string | null;
  productId: string | null;
  interactionSource?: InteractionSource;
  onProduct: OpenCustomerProduct;
  onBundle: OpenCustomerBundle;
}

// FBT items each have their own add button: there is no add-all contract for FBT (PATTERNS.md, open decision 1).
const RELATED_SECTIONS = [
  { type: 'FBT', title: 'Frequently Bought Together', headingId: 'product-fbt-title', select: productFbt },
  { type: 'CROSS_SELL', title: 'You May Also Like', headingId: 'product-cross-sell-title', select: productCrossSell },
] as const;

export function CustomerProductDetailView({ storeSlug, productId, user, onBack, onHome, onStore,
  onLogin, onProfile, onLogout, onCart, onProduct, onBundle, interactionSource }: Props & { onBack: () => void }) {
  const id = /^\d+$/.test(productId ?? '') ? Number(productId) : 0;
  const valid = isStoreSlug(storeSlug) && id > 0 && id <= 2147483647;
  const loadProduct = useCallback((signal: AbortSignal) => valid && storeSlug
    ? customerApi.product(storeSlug, id, signal) : Promise.reject(new CustomerApiError(404)), [valid, storeSlug, id]);
  const stores = useCustomerResource(customerApi.stores);
  const result = useCustomerResource(loadProduct);
  const product = result.data;
  const loadHome = useCallback((signal: AbortSignal) => product && storeSlug ? customerApi.home(storeSlug, signal) : Promise.resolve(undefined), [Boolean(product), storeSlug]);
  const home = useCustomerResource(loadHome);
  const combos = productCombos(home.data, id);
  const hasCompanions = combos.length > 0 || RELATED_SECTIONS.some(section => section.select(home.data, id).length > 0);
  const cart = useCustomerCart(product && storeSlug ? storeSlug : '', user);
  const storeName = stores.data?.find(store => store.storeSlug === storeSlug)?.name ?? cart.cart?.store.name ?? 'Store';
  const { saved, toggle } = useSavedCustomerProducts();
  const savedKey = `${storeSlug}/${id}`;
  const [quantity, setQuantity] = useState(1);
  const [feedbackSection, setFeedbackSection] = useState<string>();
  const [feedbackCombo, setFeedbackCombo] = useState<Placement>();
  const addCombo = (placement: Placement) => {
    if (!user) { onLogin(); return; }
    if (!placement.bundleKey) return;
    setFeedbackSection('BUNDLE'); setFeedbackCombo(placement);
    void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
    });
  };
  const addToCart = (productId: number, quantity: number, section?: string, source?: InteractionSource) => {
    recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
    if (!user) {
      onLogin();
      return;
    }
    setFeedbackSection(section);
    void cart.mutate({ kind: 'add', productId, quantity });
  };
  const currentSource = interactionSource?.storeSlug === storeSlug && interactionSource.productId === id
    && (interactionSource.placementType === 'CROSS_SELL' || interactionSource.placementType === 'FBT') ? interactionSource : undefined;
  const openPlacedProduct = (productId: number, source: InteractionSource | undefined) => {
    recordCustomerInteraction(user, 'CLICK', source);
    onProduct(productId, source);
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const openCart = () => { if (!user) onLogin(); else { void cart.load(); dialog.current?.showModal(); } };
  return <div className="customer-shopping customer-product-detail bg-[#f7f9f7]" lang="en">
    <CustomerHeader query="" savedCount={saved.length} savedOnly={false} cartCount={cart.count} openCart={product ? openCart : onCart}
      onHome={onHome} onLogin={onLogin} user={user} onProfile={onProfile} onLogout={onLogout} showSignInLabel />
    <main className={`${containerClass} py-6 pb-16`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="customer-text-button"><ArrowLeft size={15} />Back</button>
        <CustomerRefreshButton loading={result.loading || home.loading || stores.loading}
          onRefresh={() => { result.reload(); home.reload(); stores.reload(); }} />
      </div>
      {result.loading && <p role="status">Loading product…</p>}
      {result.error && <StoreMessage
        text={result.error.status === 404 ? 'This product could not be found in this store.' : result.error.message}
        retry={result.error.status === 404 ? undefined : result.reload} />}
      {product && <>
        <nav aria-label="Breadcrumb" className="mb-5 flex flex-wrap items-center gap-2 text-xs text-[#718378]">
          <button onClick={() => onStore(storeSlug)} className="hover:text-[#088178]">{storeName}</button><span>/</span><span>{product.name}</span>
        </nav>
        <div className="customer-detail-title mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>{product.category?.name && <p className="text-xs font-medium text-[#088178]">{product.category.name}</p>}
            <h1 className="mt-1 text-3xl font-semibold tracking-tight max-[580px]:text-2xl">{product.name}</h1></div>
          <button onClick={() => toggle(savedKey)} aria-pressed={saved.includes(savedKey)} className="flex items-center gap-2 rounded-full border border-[#e2ebe5] bg-white px-4 py-2 text-xs text-[#657a6b]">
            <Heart size={16} fill={saved.includes(savedKey) ? 'currentColor' : 'none'} />{saved.includes(savedKey) ? 'Saved' : 'Save product'}
          </button>
        </div>
        <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(330px,.95fr)] gap-5 max-[900px]:grid-cols-1">
          <section className="rounded-2xl border border-[#e8eeea] bg-white p-5 max-[580px]:p-3" aria-label="Product image">
            <div className="grid min-h-[465px] place-items-center rounded-xl bg-[#f6f8f6] p-10 max-[580px]:min-h-[320px] max-[580px]:p-6">
              <ProductImage src={product.imageUrl} name={product.name} className="max-h-[410px] w-full object-contain max-[580px]:max-h-[290px]" />
            </div>
          </section>
          <section className="customer-detail-info space-y-4" aria-label="Purchase information">
            <div className="rounded-2xl border border-[#e8eeea] bg-white p-6 max-[580px]:p-5">
              <div className="rounded-xl bg-[#fff3f0] p-5">
                <strong className="text-4xl font-bold tracking-tight text-[#dd5947] max-[580px]:text-3xl">{money(customerProductPrice(product))}</strong>
                <p className="mt-2 text-xs text-[#9b746c]">Price per {unitLabel(product.unit)}</p>
              </div>
              <p className="mt-5 rounded-xl border border-[#e2ebe5] p-4 text-sm text-[#146b52]">{product.availability === 'AVAILABLE' ? 'In stock' : 'Out of Stock'}</p>
              <div className="mt-6 flex flex-wrap items-center gap-3"><span className="text-sm font-medium">Quantity</span>
                <div className="flex items-center overflow-hidden rounded-lg border border-[#dce6df]">
                  <button onClick={() => setQuantity(quantity - 1)} disabled={quantity <= 1} className="p-3 disabled:opacity-40" aria-label="Decrease quantity"><Minus size={16} /></button>
                  <span className="min-w-10 text-center text-sm font-semibold">{quantity}</span>
                  <button onClick={() => setQuantity(quantity + 1)} disabled={quantity >= 99 || product.availability !== 'AVAILABLE'} className="p-3 disabled:opacity-40" aria-label="Increase quantity"><Plus size={16} /></button>
                </div>
              </div>
              <div className="mt-6 grid grid-cols-[1fr_auto] gap-3 max-[580px]:grid-cols-1">
                <button onClick={() => addToCart(id, quantity, undefined, currentSource)}
                  disabled={product.availability !== 'AVAILABLE' || cart.blocked || result.loading}
                  className="flex min-h-13 items-center justify-center gap-2 rounded-xl bg-[#088178] px-6 text-sm font-semibold text-white hover:bg-[#066c66] disabled:opacity-50"><ShoppingCart size={18} />Add to cart</button>
                <button onClick={openCart} className="flex min-h-13 items-center justify-center gap-2 rounded-xl border border-[#088178] px-5 text-sm font-semibold text-[#088178] hover:bg-[#f1faf6]">View cart <ArrowRight size={16} /></button>
              </div>
              {!feedbackSection && cart.message && <p className="mt-3 text-xs text-[#167c63]" role="status">{cart.message}</p>}
            </div>
            <button onClick={() => onStore(storeSlug)} className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d6e7dd] py-3 text-sm font-medium text-[#088178] hover:bg-[#f2faf5]"><Store size={16} />Visit {storeName} <ArrowRight size={15} /></button>
          </section>
        </div>
        {product.description && <section className="mt-8 rounded-2xl border border-[#e8eeea] bg-white p-6 max-[580px]:p-5" aria-labelledby="product-details-title">
          <h2 id="product-details-title" className="text-xl font-semibold">Product details</h2>
          <p className="mt-4 whitespace-pre-line text-sm leading-6 text-[#65796d]">{product.description}</p>
        </section>}
        {home.loading && <p className="mt-8 text-sm text-[#65796d]" role="status">Loading product suggestions…</p>}
        {home.error && <div className="mt-8"><StoreMessage text="Could not load product suggestions." retry={home.reload} /></div>}
        {RELATED_SECTIONS.map(({ type, title, headingId, select }) => {
          const related = select(home.data, id);
          if (related.length === 0) return null;
          return <section key={type} className="customer-related mt-8" aria-labelledby={headingId} data-module={type}>
            <SectionHeading id={headingId} title={title} />
            {feedbackSection === type && cart.message && <div role="status" className="mb-4 rounded-xl border border-[#e2ebe5] bg-white p-3 text-sm text-[#167c63]">
              <p>{cart.message}</p>
              {cart.signInRequired && <button onClick={onLogin} className="mt-2 underline">Sign in</button>}
              {cart.needsReload && !cart.signInRequired && !cart.pending && <button onClick={() => void cart.load()} className="mt-2 underline">Reload cart</button>}
            </div>}
            <div className="grid grid-cols-4 gap-4 max-[800px]:grid-cols-3 max-[580px]:grid-cols-2 max-[580px]:gap-2">
              {related.map(({ product: item, placement }) => {
                const source = placementInteractionSource(storeSlug, placement, item.productId);
                const key = `${storeSlug}/${item.productId}`;
                return <ProductCard key={key} product={item} showAvailability blocked={cart.blocked}
                  productHref={customerPath(storeSlug, String(item.productId))} onOpen={() => openPlacedProduct(item.productId, source)}
                  saved={saved.includes(key)} onSave={() => toggle(key)}
                  quantity={cart.cart?.items.find(line => line.productId === item.productId)?.quantity ?? 0}
                  onAdd={() => addToCart(item.productId, 1, type, source)} />;
              })}
            </div>
          </section>;
        })}
        {combos.length > 0 && <section className="customer-product-combos mt-8" aria-labelledby="product-combos-title" data-module="BUNDLE">
          <SectionHeading id="product-combos-title" title="Related Bundles" />
          {feedbackSection === 'BUNDLE' && feedbackCombo && (cart.message || cart.pending) && <div role="status" className="customer-reco-feedback">
            {cart.pending ? <p>Adding bundle…</p> : <>
              <p>{cart.message}</p>
              {cart.components && <CustomerBundleResult components={cart.components} products={feedbackCombo.products} />}
              {cart.components?.every(item => item.added === 0) && <p>No products were added.</p>}
              {cart.signInRequired && <button onClick={onLogin}>Sign in</button>}
              {cart.needsReload && !cart.signInRequired && <button onClick={() => void cart.load()}>Reload cart</button>}
            </>}
          </div>}
          <div className="customer-combo-list">{combos.map(placement => <CustomerComboCard key={placement.blockNo} storeSlug={storeSlug!} placement={placement}
            user={user} blocked={cart.blocked || home.loading} onAdd={addCombo} onOpen={onBundle} onProduct={onProduct} />)}</div>
        </section>}
        {home.data?.fallbackType === null && !hasCompanions && <section className="mt-10" aria-label="Current store recommendations">
          <div className="customer-section-heading"><h2>Recommendations from {storeName}</h2></div>
          <CustomerRecommendations home={home.data} user={user} onProduct={onProduct}
            onStore={() => onStore(storeSlug)} card={(item, placement) => <ProductCard key={item.productId} product={item} quantity={0}
              saved={saved.includes(`${storeSlug}/${item.productId}`)} onSave={() => toggle(`${storeSlug}/${item.productId}`)}
              onOpen={() => openPlacedProduct(item.productId, placementInteractionSource(storeSlug, placement, item.productId))} />} />
        </section>}
        <CustomerCartDialog user={user} dialogRef={dialog} storeName={cart.cart?.store.name ?? storeName} state={cart} onLogin={onLogin} onFullCart={onCart} />
      </>}
    </main>
  </div>;
}
