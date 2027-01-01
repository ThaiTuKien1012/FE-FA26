import { descriptionBlocks } from '../customerDesign';
import { CustomerSurface } from './CustomerSurface';
import { OtherShelves } from './CustomerShelves';
import { views } from '../viewHistory';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Minus, Plus, ShoppingBag } from 'lucide-react';
import { CustomerApiError, customerApi, isStoreSlug } from '../customer.api';
import type { StoreProduct } from '../customer.types';
import { productCombos, productCrossSell, productFbt } from '../customerRecommendationPlacements';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerPath } from '../customerRoutes';
import { customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerOfferDetails } from './CustomerOfferDetails';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerAddNotice } from './CustomerAddNotice';
import { CustomerRelatedCombos } from './CustomerRelatedCombos';
import { CustomerHeader } from './CustomerHeader';
import { ProductImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
import '../customer-shopping.css';
import '../customer-product.css';
import '../customer-recommendations.css';

interface Props extends CustomerNavigation {
  storeSlug: string | null;
  productId: string | null;
  interactionSource?: InteractionSource;
  onProduct: OpenCustomerProduct;
  onBundle: OpenCustomerBundle;
  onBack: () => void;
}

const unitNames: Record<string, string> = { head: 'item', kg: 'kg', pack: 'pack', loaf: 'loaf', bottle: 'bottle', box: 'box', jar: 'jar', tub: 'tub', cup: 'cup', bar: 'bar', punnet: 'punnet', bag: 'bag', each: 'item', carton: 'carton', can: 'can' };

export function CustomerProductDetailView({ storeSlug, productId, user, onHome, onStore,
  onLogin, onProfile, onLogout, onCart, onCartForStore, onProduct, onBundle, interactionSource }: Props) {
  const id = /^\d+$/.test(productId ?? '') ? Number(productId) : 0;
  const valid = isStoreSlug(storeSlug) && id > 0 && id <= 2147483647;
  const loadProduct = useCallback((signal: AbortSignal) => valid && storeSlug
    ? customerApi.product(storeSlug, id, signal) : Promise.reject(new CustomerApiError(404)), [valid, storeSlug, id]);
  const stores = useCustomerResource(customerApi.stores);
  const result = useCustomerResource(loadProduct);
  const product = result.data;
  const blocks = descriptionBlocks(product?.description);
  const first = blocks[0];
  const preview = first?.kind === 'list' ? first.items[0] : first?.text;
  const loadHome = useCallback((signal: AbortSignal) => product && storeSlug ? customerApi.home(storeSlug, signal) : Promise.resolve(undefined), [Boolean(product), storeSlug]);
  const home = useCustomerResource(loadHome);
  useEffect(() => {
    if (product && storeSlug && home.data?.personalisation && (!user || user.role === 'End-Customer'))
      views.open(storeSlug, product.productId);
  }, [product?.productId, storeSlug, home.data?.personalisation, user?.id]);
  const fbt = productFbt(home.data, id);
  const cross = productCrossSell(home.data, id);
  const hasPlaced = fbt.length + cross.length > 0;
  const combos = productCombos(home.data, id);
  const cart = useCustomerCart(product && storeSlug ? storeSlug : '', user);
  const storeName = stores.data?.find(store => store.storeSlug === storeSlug)?.name ?? cart.cart?.store.name ?? 'this store';
  const [quantity, setQuantity] = useState(1);
  const [feedbackSection, setFeedbackSection] = useState<string>();
  const [notice, setNotice] = useState<{ item: StoreProduct; quantity: number; error: boolean; sequence: number } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  const dialog = useRef<HTMLDialogElement>(null);
  const openCart = () => { if (!user) (onCart ?? onLogin)(); else { void cart.load(); dialog.current?.showModal(); } };
  const addToCart = async (item: StoreProduct, count: number, source?: InteractionSource, section?: string) => {
    recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
    setFeedbackSection(section);
    if (!user) { onLogin(); return false; }
    setNotice(null);
    const error = await cart.mutate({ kind: 'add', productId: item.productId, quantity: count });
    setNotice(previous => ({ item, quantity: count, error: Boolean(error), sequence: (previous?.sequence ?? 0) + 1 }));
    return !error;
  };
  const currentSource = interactionSource?.storeSlug === storeSlug && interactionSource.productId === id
    && (['BANNER', 'CROSS_SELL', 'FBT'].includes(interactionSource.placementType)) ? interactionSource : undefined;
  const openPlacedProduct = (productId: number, source: InteractionSource | undefined) => {
    recordCustomerInteraction(user, 'CLICK', source);
    onProduct(productId, source);
  };

  const relatedCombos = home.data && <CustomerRelatedCombos combos={combos} store={home.data.store} storeCart={cart} user={user} loading={home.loading} onLogin={onLogin} onReload={home.reload} onBundle={onBundle} onProduct={onProduct} />;
  return <CustomerSurface industry={home.data?.store.industry ?? stores.data?.find(store => store.storeSlug === storeSlug)?.industry} className="customer-shopping customer-product-page">
    {notice && <CustomerAddNotice name={notice.item.name} imageUrl={notice.item.imageUrl} storeName={storeName} quantity={notice.quantity} error={notice.error} onDismiss={() => setNotice(null)} onCart={onCart ?? openCart} />}
    <a className="customer-skip" href="#product-main">Skip to product</a>
    <CustomerHeader storeSlug={isStoreSlug(storeSlug) ? storeSlug : null} stores={stores.data ?? []} onStore={onStore} cartCount={cart.count} openCart={product ? openCart : onCart}
      onHome={onHome} onLogin={onLogin} user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="product-main" className={`${containerClass} customer-product-main`}>
      <nav aria-label="Breadcrumb" className="customer-product-breadcrumb">
        {isStoreSlug(storeSlug) && <button type="button" className="customer-product-back" aria-label={`Back to ${storeName}`} title={`Back to ${storeName}`} onClick={() => onStore(storeSlug)}><ArrowLeft size={20} aria-hidden="true" /></button>}
        <button type="button" onClick={onHome}>Home</button>
        {isStoreSlug(storeSlug) && <><span>/</span><button type="button" onClick={() => onStore(storeSlug)}>{storeName}</button></>}
        {product && <><span>/</span><span aria-current="page">{product.name}</span></>}</nav>
      {result.loading && <p role="status" className="customer-product-state">Loading product…</p>}
      {result.error && <div role="alert" className="customer-product-state"><strong>{result.error.status === 404 ? 'Product not found' : 'Could not load this product'}</strong><p>{result.error.status === 404 ? 'This product is not available at the selected store.' : 'Please try again in a moment.'}</p>{result.error.status !== 404 && <button type="button" onClick={result.reload}>Try again</button>}</div>}
      {product && <>
        <div className="customer-product-layout">
          <section className={`customer-product-gallery${product.promotion ? ' is-offer' : ''}`} aria-label="Product image">
            <ProductImage src={product.imageUrl} name={product.name} className="customer-product-photo" english />
          </section>
          <section className="customer-product-purchase" aria-label="Product information">
            {product.category?.name && <span className="customer-product-category">{product.category.name}</span>}
            <h1>{product.name}</h1>
            <div className="customer-product-price"><strong>{money(customerProductPrice(product))}</strong><span>/ {unitNames[product.unit] ?? product.unit}</span></div>
            <CustomerOfferDetails offer={product.promotion} />
            <div className={`customer-product-stock ${product.availability === 'AVAILABLE' ? 'is-available' : 'is-unavailable'}`}><span />{product.availability === 'AVAILABLE' ? 'In stock' : 'Out of stock'}</div>
            {preview && <div className="product-preview"><p>{preview}</p>
              <button onClick={() => document.getElementById('product-details-title')?.focus()}>See details</button>
            </div>}
            <div className="product-controls">
            <div className="customer-product-quantity-row"><span>Quantity</span><div className="customer-product-quantity"><button type="button" onClick={() => setQuantity(value => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label="Decrease quantity"><Minus size={17} /></button><strong>{quantity}</strong><button type="button" onClick={() => setQuantity(value => Math.min(99, value + 1))} disabled={quantity >= 99 || product.availability !== 'AVAILABLE'} aria-label="Increase quantity"><Plus size={17} /></button></div></div>
            <button type="button" className="customer-product-add" onClick={() => addToCart(product, quantity, currentSource)} disabled={product.availability !== 'AVAILABLE' || cart.blocked || result.loading}><ShoppingBag size={20} />{product.availability === 'AVAILABLE' ? 'Add to cart' : 'Out of stock'}<ArrowRight size={19} /></button>
            </div>
            <button type="button" className="customer-product-view-cart" onClick={onCart}>View cart <ArrowRight size={16} /></button>
          </section>
        </div>
        <section className="customer-product-description" aria-labelledby="product-details-title">
          <h2 id="product-details-title" tabIndex={-1}>Product details</h2>
          {blocks.length > 0 && <ProductDescription key={product.productId} blocks={blocks} />}
          <dl>
            {product.category?.name && <div><dt>Category</dt><dd>{product.category.name}</dd></div>}
            <div><dt>Unit</dt><dd>{unitNames[product.unit] ?? product.unit}</dd></div>
            <div><dt>Store</dt><dd>{storeName}</dd></div>
          </dl>
        </section>
        {home.loading && <p role="status" className="customer-product-state">Loading recommendations…</p>}
        {home.error && <div role="alert" className="customer-product-state">Could not load recommendations. <button type="button" onClick={home.reload}>Try again</button></div>}
        {([{ key: 'FBT', title: 'Frequently Bought Together', products: fbt },
          { key: 'CROSS_SELL', title: 'You May Also Like', products: cross }] as const).map(section => {
          if (!section.products.length) return null;
          return <section key={section.key} className="customer-product-related" aria-labelledby={`product-${section.key.toLowerCase().replace('_', '-')}-title`} data-module={section.key}><div className="customer-product-related-heading"><h2 id={`product-${section.key.toLowerCase().replace('_', '-')}-title`}>{section.title}</h2></div>
            {feedbackSection === section.key && cart.message && <p role="status">{cart.message}</p>}
            <div className="customer-product-related-grid">{section.products.map(({ product: item, placement }) => {
              const source = placementInteractionSource(storeSlug, placement, item.productId);
              return <ProductCard key={`${storeSlug}/${item.productId}`} product={item} showAvailability blocked={cart.blocked} english showQuantityBadge={false}
                productHref={customerPath(storeSlug, String(item.productId))} onOpen={() => openPlacedProduct(item.productId, source)}
                quantity={cart.cart?.items.find(line => line.productId === item.productId)?.quantity ?? 0}
                onAdd={() => addToCart(item, 1, source, section.key)} />;
            })}</div>
          </section>;
        })}
        {hasPlaced && relatedCombos}
        <OtherShelves key={`${storeSlug}/${id}/${user?.id}`} slug={storeSlug!} page={id} signedIn={user?.role === 'End-Customer'}
          version={cart.cart?.version} blocked={cart.blocked} loading={home.loading} loaded={!!home.data} active={!!home.data?.campaignName}
          comboMembers={combos.flatMap(combo => combo.products.map(p => p.productId))}
          placed={[...fbt, ...cross].map(p => p.product.productId)} items={cart.cart?.items ?? []}
          onProduct={onProduct} onAdd={item => addToCart(item, 1)} />
        {!hasPlaced && relatedCombos}
        <CustomerCartDialog user={user} dialogRef={dialog} storeName={cart.cart?.store.name ?? storeName} state={cart} onLogin={onLogin} onFullCart={onCart} onNavigateCart={onCartForStore} english />
      </>}
    </main>
  </CustomerSurface>;
}

function ProductDescription({ blocks }: { blocks: ReturnType<typeof descriptionBlocks> }) {
  const content = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const node = content.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setLong(node.offsetHeight > 192));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <div>
    <div id="description-copy" className={expanded ? '' : `description-fold${long ? ' is-long' : ''}`}>
      <div ref={content}>
        {blocks.map((block, i) => block.kind === 'paragraph' ? <p key={i}>{block.text}</p>
          : <ul key={i}>{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>)}
      </div>
    </div>
    {long && <button aria-controls="description-copy" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>{expanded ? 'Show less' : 'Show more'}</button>}
  </div>;
}
