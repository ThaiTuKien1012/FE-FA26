import { useTranslate } from '../../../i18n/LanguageProvider';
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
import { customerProductPrice, useCustomerMoney } from '../customerMoney';
import { unitLabel } from '../data/customerLocale';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { CustomerOfferDetails } from './CustomerOfferDetails';
import { CustomerCartDialog } from './CustomerCartDialog';
import { CustomerAddNotice } from './CustomerAddNotice';
import { CustomerRelatedCombos } from './CustomerRelatedCombos';
import { CustomerHeader } from './CustomerHeader';
import { ProductImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from '../customerNavigation';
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

export function CustomerProductDetailView({ storeSlug, productId, user, onHome, onStore,
  onLogin, onProfile, onLogout, onCart, onCartForStore, onProduct, onBundle, interactionSource }: Props) {
  const t = useTranslate();
  const money = useCustomerMoney();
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
  const storeName = stores.data?.find(store => store.storeSlug === storeSlug)?.name ?? cart.cart?.store.name ?? t('common.thisStore');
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
    <a className="customer-skip" href="#product-main">{t('product.skip')}</a>
    <CustomerHeader storeSlug={isStoreSlug(storeSlug) ? storeSlug : null} stores={stores.data ?? []} onStore={onStore} cartCount={cart.count} openCart={product ? openCart : onCart}
      onHome={onHome} onLogin={onLogin} user={user} onProfile={onProfile} onLogout={onLogout} />
    <main id="product-main" className={`${containerClass} customer-product-main`}>
      <nav aria-label={t('product.breadcrumb')} className="customer-product-breadcrumb">
        {isStoreSlug(storeSlug) && <button type="button" className="customer-product-back" aria-label={t('product.backTo', { store: storeName })} title={t('product.backTo', { store: storeName })} onClick={() => onStore(storeSlug)}><ArrowLeft size={20} aria-hidden="true" /></button>}
        <button type="button" onClick={onHome}>{t('common.home')}</button>
        {isStoreSlug(storeSlug) && <><span>/</span><button type="button" onClick={() => onStore(storeSlug)}>{storeName}</button></>}
        {product && <><span>/</span><span aria-current="page">{product.name}</span></>}</nav>
      {result.loading && <p role="status" className="customer-product-state">{t('product.loading')}</p>}
      {result.error && <div role="alert" className="customer-product-state"><strong>{t(result.error.status === 404 ? 'product.notFound' : 'product.failed')}</strong><p>{t(result.error.status === 404 ? 'product.notFoundHint' : 'product.failedHint')}</p>{result.error.status !== 404 && <button type="button" onClick={result.reload}>{t('common.tryAgain')}</button>}</div>}
      {product && <>
        <div className="customer-product-layout">
          <section className={`customer-product-gallery${product.promotion ? ' is-offer' : ''}`} aria-label={t('product.image')}>
            <ProductImage src={product.imageUrl} name={product.name} className="customer-product-photo" />
          </section>
          <section className="customer-product-purchase" aria-label={t('product.information')}>
            {product.category?.name && <span className="customer-product-category">{product.category.name}</span>}
            <h1>{product.name}</h1>
            <div className="customer-product-price"><strong>{money(customerProductPrice(product))}</strong><span>/ {unitLabel(product.unit, t)}</span></div>
            <CustomerOfferDetails offer={product.promotion} />
            <div className={`customer-product-stock ${product.availability === 'AVAILABLE' ? 'is-available' : 'is-unavailable'}`}><span />{t(product.availability === 'AVAILABLE' ? 'common.inStock' : 'common.outOfStock')}</div>
            {preview && <div className="product-preview"><p>{preview}</p>
              <button onClick={() => document.getElementById('product-details-title')?.focus()}>{t('product.seeDetails')}</button>
            </div>}
            <div className="product-controls">
            <div className="customer-product-quantity-row"><span>{t('common.quantity')}</span><div className="customer-product-quantity"><button type="button" onClick={() => setQuantity(value => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label={t('product.decrease')}><Minus size={17} /></button><strong>{quantity}</strong><button type="button" onClick={() => setQuantity(value => Math.min(99, value + 1))} disabled={quantity >= 99 || product.availability !== 'AVAILABLE'} aria-label={t('product.increase')}><Plus size={17} /></button></div></div>
            <button type="button" className="customer-product-add" onClick={() => addToCart(product, quantity, currentSource)} disabled={product.availability !== 'AVAILABLE' || cart.blocked || result.loading}><ShoppingBag size={20} />{t(product.availability === 'AVAILABLE' ? 'common.addToCart' : 'common.outOfStock')}<ArrowRight size={19} /></button>
            </div>
            <button type="button" className="customer-product-view-cart" onClick={onCart}>{t('common.viewCart')} <ArrowRight size={16} /></button>
          </section>
        </div>
        <section className="customer-product-description" aria-labelledby="product-details-title">
          <h2 id="product-details-title" tabIndex={-1}>{t('product.details')}</h2>
          {blocks.length > 0 && <ProductDescription key={product.productId} blocks={blocks} />}
          <dl>
            {product.category?.name && <div><dt>{t('filter.category')}</dt><dd>{product.category.name}</dd></div>}
            <div><dt>{t('product.unit')}</dt><dd>{unitLabel(product.unit, t)}</dd></div>
            <div><dt>{t('product.store')}</dt><dd>{storeName}</dd></div>
          </dl>
        </section>
        {home.loading && <p role="status" className="customer-product-state">{t('product.loadingMore')}</p>}
        {home.error && <div role="alert" className="customer-product-state">{t('product.moreFailed')} <button type="button" onClick={home.reload}>{t('common.tryAgain')}</button></div>}
        {([{ key: 'FBT', title: t('row.fbt'), products: fbt },
          { key: 'CROSS_SELL', title: t('row.alsoLike'), products: cross }] as const).map(section => {
          if (!section.products.length) return null;
          return <section key={section.key} className="customer-product-related" aria-labelledby={`product-${section.key.toLowerCase().replace('_', '-')}-title`} data-module={section.key}><div className="customer-product-related-heading"><h2 id={`product-${section.key.toLowerCase().replace('_', '-')}-title`}>{section.title}</h2></div>
            {feedbackSection === section.key && cart.notice && <p role="status">{t(cart.notice)}</p>}
            <div className="customer-product-related-grid">{section.products.map(({ product: item, placement }) => {
              const source = placementInteractionSource(storeSlug, placement, item.productId);
              return <ProductCard key={`${storeSlug}/${item.productId}`} product={item} showAvailability blocked={cart.blocked} showQuantityBadge={false}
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
        <CustomerCartDialog user={user} dialogRef={dialog} storeName={cart.cart?.store.name ?? storeName} state={cart} onLogin={onLogin} onFullCart={onCart} onNavigateCart={onCartForStore} />
      </>}
    </main>
  </CustomerSurface>;
}

function ProductDescription({ blocks }: { blocks: ReturnType<typeof descriptionBlocks> }) {
  const t = useTranslate();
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
      onClick={() => setExpanded(!expanded)}>{t(expanded ? 'product.showLess' : 'product.showMore')}</button>}
  </div>;
}
