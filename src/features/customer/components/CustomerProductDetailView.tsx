import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, Minus, Plus, ShoppingBag, Store } from 'lucide-react';
import { CustomerApiError, customerApi, isStoreSlug } from '../customer.api';
import type { Placement, StoreProduct } from '../customer.types';
import { productCombos, productCrossSell, productFbt } from '../customerRecommendationPlacements';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerPath } from '../customerRoutes';
import { customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { useSavedCustomerProducts } from '../hooks/useSavedCustomerProducts';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerAddNotice } from './CustomerAddNotice';
import { CustomerComboNotice } from './CustomerComboNotice';
import { CustomerBundleResult, CustomerComboCard } from './CustomerPlacementModules';
import { CustomerHeader } from './CustomerHeader';
import { CustomerRefreshButton } from './CustomerRefreshButton';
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

export function CustomerProductDetailView({ storeSlug, productId, user, onBack, onHome, onStore,
  onLogin, onProfile, onLogout, onCart, onProduct, onBundle, interactionSource }: Props) {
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
  const cart = useCustomerCart(product && storeSlug ? storeSlug : '', user);
  const storeName = stores.data?.find(store => store.storeSlug === storeSlug)?.name ?? cart.cart?.store.name ?? 'this store';
  const { saved, toggle } = useSavedCustomerProducts();
  const savedKey = `${storeSlug}/${id}`;
  const isSaved = saved.includes(savedKey);
  const [quantity, setQuantity] = useState(1);
  const [feedbackSection, setFeedbackSection] = useState<string>();
  const [notice, setNotice] = useState<{ item: StoreProduct; quantity: number; error: boolean; sequence: number } | null>(null);
  const [comboNotice, setComboNotice] = useState<{ placement: Placement; error?: string; components?: NonNullable<typeof cart.components> } | null>(null);
  const [selectedCombo, setSelectedCombo] = useState<Placement | null>(null);
  useEffect(() => {
    if (selectedCombo && cart.message === 'Cart updated.' && cart.components) setComboNotice({ placement: selectedCombo, components: cart.components });
  }, [selectedCombo, cart.message, cart.components]);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  const dialog = useRef<HTMLDialogElement>(null);
  const openCart = () => { if (!user) (onCart ?? onLogin)(); else { void cart.load(); dialog.current?.showModal(); } };
  const addToCart = (item: StoreProduct, count: number, source?: InteractionSource, section?: string) => {
    recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
    setFeedbackSection(section);
    if (!user) { onLogin(); return; }
    setNotice(null);
    void cart.mutate({ kind: 'add', productId: item.productId, quantity: count }).then(error => {
      setNotice(previous => ({ item, quantity: count, error: Boolean(error), sequence: (previous?.sequence ?? 0) + 1 }));
    });
  };
  const addCombo = (placement: Placement) => {
    if (!user) { onLogin(); return; }
    if (!placement.bundleKey) return;
    setComboNotice(null);
    setSelectedCombo(placement);
    void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
      if (error) setComboNotice({ placement, error: 'We couldn’t add this combo. Please try again.' });
    });
  };
  const currentSource = interactionSource?.storeSlug === storeSlug && interactionSource.productId === id
    && (['BANNER', 'CROSS_SELL', 'FBT'].includes(interactionSource.placementType)) ? interactionSource : undefined;
  const openPlacedProduct = (productId: number, source: InteractionSource | undefined) => {
    recordCustomerInteraction(user, 'CLICK', source);
    onProduct(productId, source);
  };

  return <div className="customer-shopping customer-product-page" lang="en">
    {notice && <CustomerAddNotice name={notice.item.name} imageUrl={notice.item.imageUrl} storeName={storeName} quantity={notice.quantity} error={notice.error} onDismiss={() => setNotice(null)} onCart={onCart ?? openCart} />}
    {comboNotice && <CustomerComboNotice components={comboNotice.components} error={comboNotice.error} products={comboNotice.placement.products} storeName={storeName} onDismiss={() => setComboNotice(null)} onCart={onCart ?? openCart} />}
    <a className="customer-skip" href="#product-main">Skip to product</a>
    <CustomerHeader query="" savedCount={saved.length} savedOnly={false} cartCount={cart.count} openCart={product ? openCart : onCart}
      onHome={onHome} onLogin={onLogin} user={user} onProfile={onProfile} onLogout={onLogout} showSignInLabel english />
    <main id="product-main" className={`${containerClass} customer-product-main`}>
      <div className="customer-product-topline"><button type="button" onClick={onBack}><ArrowLeft size={17} /> Back to {storeName}</button><CustomerRefreshButton loading={result.loading || home.loading || stores.loading} onRefresh={() => { result.reload(); home.reload(); stores.reload(); }} /></div>
      {result.loading && <p role="status" className="customer-product-state">Loading product…</p>}
      {result.error && <div role="alert" className="customer-product-state"><strong>{result.error.status === 404 ? 'Product not found' : 'Could not load this product'}</strong><p>{result.error.status === 404 ? 'This product is not available at the selected store.' : 'Please try again in a moment.'}</p>{result.error.status !== 404 && <button type="button" onClick={result.reload}>Try again</button>}</div>}
      {product && <>
        <nav aria-label="Breadcrumb" className="customer-product-breadcrumb"><button type="button" onClick={onHome}>Home</button><span>/</span><button type="button" onClick={() => onStore(storeSlug)}>{storeName}</button><span>/</span><span aria-current="page">{product.name}</span></nav>
        <div className="customer-product-layout">
          <section className="customer-product-gallery" aria-label="Product image">
            <span className="customer-product-gallery-label">FROM {storeName}</span>
            <button type="button" className="customer-product-save" aria-label={isSaved ? `Remove ${product.name} from saved products` : `Save ${product.name}`} aria-pressed={isSaved} onClick={() => toggle(savedKey)}><Heart size={24} fill={isSaved ? 'currentColor' : 'none'} /></button>
            <ProductImage src={product.imageUrl} name={product.name} className="customer-product-photo" english />
          </section>
          <section className="customer-product-purchase" aria-label="Product information">
            <span className="customer-product-category">{product.category?.name ?? 'STORE PICK'}</span>
            <h1>{product.name}</h1>
            <button type="button" className="customer-product-store-link" onClick={() => onStore(storeSlug)}><Store size={16} /> {storeName} <ArrowRight size={15} /></button>
            <div className="customer-product-price"><strong>{money(customerProductPrice(product))}</strong><span>/ {unitNames[product.unit] ?? product.unit}</span></div>
            <div className={`customer-product-stock ${product.availability === 'AVAILABLE' ? 'is-available' : 'is-unavailable'}`}><span />{product.availability === 'AVAILABLE' ? 'In stock' : 'Out of stock'}</div>
            <div className="customer-product-quantity-row"><span>Quantity</span><div className="customer-product-quantity"><button type="button" onClick={() => setQuantity(value => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label="Decrease quantity"><Minus size={17} /></button><strong>{quantity}</strong><button type="button" onClick={() => setQuantity(value => Math.min(99, value + 1))} disabled={quantity >= 99 || product.availability !== 'AVAILABLE'} aria-label="Increase quantity"><Plus size={17} /></button></div></div>
            <button type="button" className="customer-product-add" onClick={() => addToCart(product, quantity, currentSource)} disabled={product.availability !== 'AVAILABLE' || cart.blocked || result.loading}><ShoppingBag size={20} />{product.availability === 'AVAILABLE' ? 'Add to cart' : 'Out of stock'}<ArrowRight size={19} /></button>
            <button type="button" className="customer-product-view-cart" onClick={onCart}>View cart <ArrowRight size={16} /></button>
          </section>
        </div>
        {product.description && <section className="customer-product-description" aria-labelledby="product-details-title"><span className="customer-product-category">GOOD TO KNOW</span><h2 id="product-details-title">Product details</h2><p>{product.description}</p></section>}
        {home.loading && <p role="status" className="customer-product-state">Loading recommendations…</p>}
        {home.error && <div role="alert" className="customer-product-state">Could not load recommendations. <button type="button" onClick={home.reload}>Try again</button></div>}
        {([{ key: 'FBT', title: 'Frequently Bought Together', products: productFbt(home.data, id) },
          { key: 'CROSS_SELL', title: 'You May Also Like', products: productCrossSell(home.data, id) }] as const).map(section => {
          if (!section.products.length) return null;
          return <section key={section.key} className="customer-product-related" aria-labelledby={`product-${section.key.toLowerCase().replace('_', '-')}-title`} data-module={section.key}><div className="customer-product-related-heading"><span className="customer-product-category">DISCOVER MORE</span><h2 id={`product-${section.key.toLowerCase().replace('_', '-')}-title`}>{section.title}</h2></div>
            {feedbackSection === section.key && cart.message && <p role="status">{cart.message}</p>}
            <div className="customer-product-related-grid">{section.products.map(({ product: item, placement }) => {
              const source = placementInteractionSource(storeSlug, placement, item.productId);
              const key = `${storeSlug}/${item.productId}`;
              return <ProductCard key={key} product={item} showAvailability blocked={cart.blocked} english showQuantityBadge={false}
                productHref={customerPath(storeSlug, String(item.productId))} onOpen={() => openPlacedProduct(item.productId, source)}
                saved={saved.includes(key)} onSave={() => toggle(key)} quantity={cart.cart?.items.find(line => line.productId === item.productId)?.quantity ?? 0}
                onAdd={() => addToCart(item, 1, source, section.key)} />;
            })}</div>
          </section>;
        })}
        {combos.length > 0 && <section className="customer-product-related" aria-labelledby="product-combos-title" data-module="BUNDLE"><div className="customer-product-related-heading"><span className="customer-product-category">SHOP TOGETHER</span><h2 id="product-combos-title">Related Bundles</h2></div>{comboNotice?.components && <CustomerBundleResult components={comboNotice.components} products={comboNotice.placement.products} />}<div className="customer-combo-list">{combos.map(placement => <CustomerComboCard key={placement.blockNo} storeSlug={storeSlug!} placement={placement} user={user} blocked={cart.blocked || home.loading} onAdd={addCombo} onOpen={onBundle} onProduct={onProduct} />)}</div></section>}
        <CustomerCartDialog user={user} dialogRef={dialog} storeName={cart.cart?.store.name ?? storeName} state={cart} onLogin={onLogin} onFullCart={onCart} english />
      </>}
    </main>
  </div>;
}
