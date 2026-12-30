import type { MouseEvent, ReactNode } from 'react';
import { ArrowRight, Package, ShoppingBag } from 'lucide-react';
import type { BundleComponent, PlacedProduct, Placement, StoreProduct } from '../customer.types';
import { customerBundleOffer, customerBundlePrice, customerProductPrice, formatCustomerMoney as money } from '../customerMoney';
import type { AuthUser } from '../../../services/authService';
import { placementInteractionSource, recordCustomerInteraction, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerPath } from '../customerRoutes';
import { unitLabel } from '../data/customerLocale';
import { CustomerCardPrice, CustomerWasPrice } from './CustomerCardPrice';
import { ProductImage, StoreImage } from './CustomerMedia';
import '../customer-recommendations.css';
import '../customer-cards.css';

const availabilityText = (product: StoreProduct) => product.availability === 'AVAILABLE' ? 'In stock' : 'Out of Stock';

/** Plain left clicks stay in the single-page app; modified clicks keep the real link. */
function spaLink(open: () => void, track: () => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.defaultPrevented) return;
    track();
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    open();
  };
}

export const comboPath = (storeSlug: string, blockNo: number) => '/storefront?' + new URLSearchParams({ store: storeSlug, bundle: String(blockNo) });

/** Every product is named; long titles wrap. */
export function comboTitle(products: StoreProduct[]) {
  return products.map(product => product.name).join(' + ') || 'Product combo';
}

/** Store page: the BANNER placements as prominent featured products (at most 3, selected by the caller). */
export function CustomerFeaturedBanners({ storeSlug, products, user, onProduct }: {
  storeSlug: string; products: PlacedProduct[]; user?: AuthUser | null; onProduct: OpenCustomerProduct;
}) {
  if (!products.length) return null;
  return <section className="customer-featured" aria-labelledby="customer-featured-title" lang="en" data-module="BANNER">
    <div className="customer-reco-heading"><span>FEATURED</span><h2 id="customer-featured-title">Featured Products</h2></div>
    <div className={`customer-featured-grid is-${products.length}`}>{products.map(({ product, placement }, index) => {
      const source = placementInteractionSource(storeSlug, placement, product.productId);
      const open = spaLink(() => onProduct(product.productId, source), () => recordCustomerInteraction(user, 'CLICK', source));
      return <article key={product.productId} className={`customer-featured-card${index === 0 ? ' is-lead' : ''}${product.promotion ? ' is-offer' : ''}`} data-product-id={product.productId}>
        <a className="customer-featured-media" href={customerPath(storeSlug, String(product.productId))} onClick={open} tabIndex={-1} aria-hidden="true">
          <ProductImage src={product.imageUrl} name={product.name} />
        </a>
        <div className="customer-featured-copy">
          {product.category?.name && <span className="customer-reco-kicker">{product.category.name}</span>}
          <h3><a href={customerPath(storeSlug, String(product.productId))} onClick={open}>{product.name}</a></h3>
          <CustomerWasPrice offer={product.promotion} />
          <CustomerCardPrice product={product} unit={unitLabel(product.unit)} />
          <p className="customer-reco-stock">{availabilityText(product)}</p>
          <a className="customer-reco-link" href={customerPath(storeSlug, String(product.productId))} onClick={open}>
            View product<span className="sr-only">: {product.name}</span> <ArrowRight size={16} aria-hidden="true" /></a>
        </div>
      </article>;
    })}</div>
  </section>;
}

/** One active BUNDLE block, with the products and prices returned by the Store. */
export function CustomerComboCard({ storeSlug, storeName, placement, user, blocked, headingLevel = 3, onAdd, onOpen, onProduct, feedback }: {
  storeSlug: string; storeName?: string; placement: Placement; user?: AuthUser | null; blocked: boolean; headingLevel?: 3 | 4;
  onAdd: (placement: Placement) => void; onOpen: OpenCustomerBundle; onProduct: OpenCustomerProduct; feedback?: ReactNode;
}) {
  const products = placement.products;
  const source = placementInteractionSource(storeSlug, placement);
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = customerBundlePrice(placement);
  const offer = customerBundleOffer(placement);
  const title = comboTitle(products);
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const addLabel = !placement.bundleKey ? 'Combo unavailable' : available === 0 ? 'Combo out of stock' : user ? 'Add combo to cart' : 'Sign in to add combo';
  return <article className="customer-combo-card" data-store={storeSlug} data-placement={placement.blockNo} data-combo={placement.blockNo} aria-label={`Combo: ${title}`}>
    <div className="customer-combo-card-body">
      {storeName && <p className="customer-combo-card-store">{storeName}</p>}
      <Heading>{title}</Heading>
      <p className="customer-combo-card-count">{products.length} {products.length === 1 ? 'product' : 'products'} · {available === 0 ? 'Out of Stock' : available === products.length ? 'All in stock' : `${available} of ${products.length} in stock`}</p>
      <ul className="customer-combo-card-items">{products.map(product => {
        const href = customerPath(storeSlug, String(product.productId));
        const productSource = placementInteractionSource(storeSlug, placement, product.productId);
        return <li key={product.productId} data-product-id={product.productId}>
          <a href={href} onClick={spaLink(() => onProduct(product.productId, productSource), () => recordCustomerInteraction(user, 'CLICK', productSource))}>
            <span className="customer-combo-card-photo"><StoreImage src={product.imageUrl} alt="" className="customer-combo-card-img" fallback={<Package size={22} aria-hidden="true" />} /></span>
            <span className="customer-combo-card-product">
              {/* Adding a combo puts one of each in-stock product in the cart. */}
              <span>{product.availability === 'AVAILABLE' && '1 × '}{product.name}</span>
              {product.availability !== 'AVAILABLE' && <small>Out of Stock</small>}
            </span>
          </a>
          <span className="customer-combo-card-price">{money(product.sellingPrice)}</span>
        </li>;
      })}</ul>
      {available > 0 && available < products.length && <p className="customer-reco-note">Only in-stock products can be added.</p>}
      <div className="customer-combo-card-sum">
        <CustomerWasPrice offer={offer} />
        <p className="customer-combo-card-total"><span>Combo total</span><strong>{money(total)}</strong></p>
      </div>
      <div className="customer-combo-card-actions">
        <button type="button" className="customer-reco-primary" disabled={!placement.bundleKey || available === 0 || (Boolean(user) && blocked)} onClick={() => {
          recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
          onAdd(placement);
        }}>
          <ShoppingBag size={17} aria-hidden="true" />{addLabel}</button>
        <a className="customer-reco-secondary" href={comboPath(storeSlug, placement.blockNo)} onClick={spaLink(() => onOpen(placement.blockNo, source), () => recordCustomerInteraction(user, 'CLICK', source))}>
          View combo details<span className="sr-only">: {title}</span></a>
      </div>
      {feedback}
    </div>
  </article>;
}

/** Server result of one whole-bundle add: each component's requested and added quantity (added 0 = skipped). */
export function CustomerBundleResult({ components, products }: { components: BundleComponent[]; products: StoreProduct[] }) {
  const name = (id: number) => products.find(product => product.productId === id)?.name ?? `Product #${id}`;
  return <ul className="customer-bundle-result" aria-label="Combo add results">{components.map(item =>
    <li key={item.productId} data-added={item.added}>{item.added > 0 ? 'Added' : 'Skipped'}: {name(item.productId)} {item.added}/{item.requested}</li>)}</ul>;
}

/** Compact, keyboard-scrollable rail of suggestions; each item has its own add button. */
export function CustomerSuggestionRail({ id, title, storeSlug, products, user, blocked, busy, onAdd, onProduct }: {
  id: string; title: string; storeSlug: string; products: PlacedProduct[]; user?: AuthUser | null; blocked: boolean; busy?: boolean;
  onAdd: (product: StoreProduct) => void; onProduct: OpenCustomerProduct;
}) {
  if (!products.length) return null;
  return <section className="customer-suggestions" aria-labelledby={id} lang="en">
    <h2 id={id}>{title}</h2>
    <ul className="customer-suggestion-rail" tabIndex={0} aria-label={title}>{products.map(({ product, placement }) =>
      <li key={product.productId}><CustomerSuggestionItem storeSlug={storeSlug} product={product} placement={placement} user={user} blocked={blocked} busy={busy} onAdd={onAdd} onProduct={onProduct} /></li>)}</ul>
  </section>;
}

export function CustomerSuggestionItem({ storeSlug, product, placement, user, blocked, busy, onAdd, onProduct, compact = false }: {
  storeSlug: string; product: StoreProduct; placement: Placement; user?: AuthUser | null; blocked: boolean; busy?: boolean; compact?: boolean;
  onAdd: (product: StoreProduct) => void; onProduct: OpenCustomerProduct;
}) {
  const href = customerPath(storeSlug, String(product.productId));
  const source = placementInteractionSource(storeSlug, placement, product.productId);
  const open = spaLink(() => onProduct(product.productId, source), () => recordCustomerInteraction(user, 'CLICK', source));
  return <article className={`customer-suggestion${compact ? ' is-compact' : ''}${product.promotion ? ' is-offer' : ''}`} data-product-id={product.productId}>
    <a className="customer-suggestion-image" href={href} onClick={open} tabIndex={-1} aria-hidden="true">
      <ProductImage src={product.imageUrl} name={product.name} /></a>
    <div className="customer-suggestion-copy">
      <h3><a href={href} onClick={open}>{product.name}</a></h3>
      <CustomerWasPrice offer={product.promotion} />
      <CustomerCardPrice product={product} unit={unitLabel(product.unit)} />
      <p className="customer-reco-stock">{availabilityText(product)}</p>
    </div>
    <button type="button" className="customer-suggestion-add" disabled={blocked || product.availability !== 'AVAILABLE'} aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) return;
        recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
        onAdd(product);
      }} aria-label={`Add ${product.name} to cart`}>Add</button>
  </article>;
}
