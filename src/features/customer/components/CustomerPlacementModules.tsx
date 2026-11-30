import type { MouseEvent } from 'react';
import { ArrowRight, Plus, ShoppingBag } from 'lucide-react';
import type { BundleComponent, Placement, StoreProduct } from '../customer.types';
import { formatCustomerMoney as money } from '../customerMoney';
import { customerPath } from '../customerRoutes';
import { unitLabel } from '../data/customerLocale';
import { ProductImage } from './CustomerMedia';
import '../customer-recommendations.css';

// Owner-selected recommendation placements (PATTERNS.md, 2026-11-30). Vietnamese copy; prices are the
// current public selling prices only: no discount, saving, popularity or personalisation claim.

const availabilityText = (product: StoreProduct) => product.availability === 'AVAILABLE' ? 'Còn hàng' : 'Hết hàng';

/** Plain left clicks stay in the single-page app; modified clicks keep the real link. */
function spaLink(open: () => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    open();
  };
}

export const comboPath = (storeSlug: string, blockNo: number) => `${customerPath(storeSlug)}&bundle=${blockNo}`;

export function comboTitle(products: StoreProduct[]) {
  return products.slice(0, 2).map(product => product.name).join(' + ') + (products.length > 2 ? ` + ${products.length - 2} sản phẩm khác` : '');
}

/** Store page: the BANNER placements as prominent featured products (at most 3, selected by the caller). */
export function CustomerFeaturedBanners({ storeSlug, products, onProduct }: {
  storeSlug: string; products: StoreProduct[]; onProduct: (id: number) => void;
}) {
  if (!products.length) return null;
  return <section className="customer-featured" aria-labelledby="customer-featured-title" lang="vi" data-module="BANNER">
    <div className="customer-reco-heading"><span>NỔI BẬT</span><h2 id="customer-featured-title">Nổi bật tại cửa hàng</h2></div>
    <div className={`customer-featured-grid is-${products.length}`}>{products.map((product, index) =>
      <article key={product.productId} className={`customer-featured-card${index === 0 ? ' is-lead' : ''}`} data-product-id={product.productId}>
        <a className="customer-featured-media" href={customerPath(storeSlug, String(product.productId))} onClick={spaLink(() => onProduct(product.productId))} tabIndex={-1} aria-hidden="true">
          <ProductImage src={product.imageUrl} name={product.name} />
        </a>
        <div className="customer-featured-copy">
          {product.category?.name && <span className="customer-reco-kicker">{product.category.name}</span>}
          <h3><a href={customerPath(storeSlug, String(product.productId))} onClick={spaLink(() => onProduct(product.productId))}>{product.name}</a></h3>
          <p className="customer-reco-price"><strong>{money(product.sellingPrice)}</strong> / {unitLabel(product.unit)}</p>
          <p className="customer-reco-stock">{availabilityText(product)}</p>
          <a className="customer-reco-link" href={customerPath(storeSlug, String(product.productId))} onClick={spaLink(() => onProduct(product.productId))}>
            Xem sản phẩm<span className="sr-only">: {product.name}</span> <ArrowRight size={16} aria-hidden="true" /></a>
        </div>
      </article>)}</div>
  </section>;
}

/**
 * One BUNDLE block as a combo. "Thêm cả combo" posts its bundleKey (one click = one whole bundle, F10);
 * the link opens the existing combo detail page.
 */
export function CustomerComboCard({ storeSlug, placement, signedIn, blocked, headingLevel = 3, onAdd, onOpen, onProduct }: {
  storeSlug: string; placement: Placement; signedIn: boolean; blocked: boolean; headingLevel?: 3 | 4;
  onAdd: (placement: Placement) => void; onOpen: (blockNo: number) => void; onProduct: (id: number) => void;
}) {
  const products = placement.products;
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = products.reduce((sum, product) => sum + product.sellingPrice, 0);
  const title = comboTitle(products);
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const addLabel = !placement.bundleKey ? 'Combo chưa khả dụng' : available === 0 ? 'Combo tạm hết hàng' : signedIn ? 'Thêm cả combo' : 'Đăng nhập để thêm combo';
  return <article className="customer-combo-card" data-combo={placement.blockNo} aria-label={`Combo: ${title}`}>
    <div className="customer-combo-card-media" aria-hidden="true">{products.slice(0, 4).map(product =>
      <span key={product.productId} className="customer-combo-card-photo"><ProductImage src={product.imageUrl} name={product.name} /></span>)}
      {products.length > 4 && <span className="customer-combo-card-more">+{products.length - 4}</span>}
    </div>
    <div className="customer-combo-card-body">
      <Heading>{title}</Heading>
      <p className="customer-reco-stock">{products.length} sản phẩm · {available === products.length ? 'Tất cả còn hàng' : `${available}/${products.length} còn hàng`}</p>
      <ul className="customer-combo-card-items">{products.map(product => <li key={product.productId}>
        <a href={customerPath(storeSlug, String(product.productId))} onClick={spaLink(() => onProduct(product.productId))}>{product.name}</a>
        <span>{money(product.sellingPrice)}{product.availability !== 'AVAILABLE' && <small> · Hết hàng</small>}</span>
      </li>)}</ul>
      <p className="customer-combo-card-total"><span>Tổng theo giá hiện tại</span><strong>{money(total)}</strong></p>
      {available > 0 && available < products.length && <p className="customer-reco-note">Chỉ các sản phẩm còn hàng được thêm vào giỏ.</p>}
      <div className="customer-combo-card-actions">
        <button type="button" className="customer-reco-primary" disabled={!placement.bundleKey || available === 0 || (signedIn && blocked)} onClick={() => onAdd(placement)}>
          <ShoppingBag size={17} aria-hidden="true" />{addLabel}</button>
        <a className="customer-reco-secondary" href={comboPath(storeSlug, placement.blockNo)} onClick={spaLink(() => onOpen(placement.blockNo))}>
          Xem chi tiết combo<span className="sr-only">: {title}</span></a>
      </div>
    </div>
  </article>;
}

/** Server result of one whole-bundle add: each component's requested and added quantity (added 0 = skipped). */
export function CustomerBundleResult({ components, products }: { components: BundleComponent[]; products: StoreProduct[] }) {
  const name = (id: number) => products.find(product => product.productId === id)?.name ?? `Sản phẩm #${id}`;
  return <ul className="customer-bundle-result" aria-label="Kết quả thêm combo">{components.map(item =>
    <li key={item.productId} data-added={item.added}>{item.added > 0 ? 'Đã thêm' : 'Chưa thêm'}: {name(item.productId)} {item.added}/{item.requested}</li>)}</ul>;
}

/** Compact, keyboard-scrollable rail of suggestions; each item has its own add button. */
export function CustomerSuggestionRail({ id, title, storeSlug, products, blocked, onAdd, onProduct }: {
  id: string; title: string; storeSlug: string; products: StoreProduct[]; blocked: boolean;
  onAdd: (product: StoreProduct) => void; onProduct: (id: number) => void;
}) {
  if (!products.length) return null;
  return <section className="customer-suggestions" aria-labelledby={id} lang="vi">
    <h2 id={id}>{title}</h2>
    <ul className="customer-suggestion-rail" tabIndex={0} aria-label={title}>{products.map(product =>
      <li key={product.productId}><CustomerSuggestionItem storeSlug={storeSlug} product={product} blocked={blocked} onAdd={onAdd} onProduct={onProduct} /></li>)}</ul>
  </section>;
}

export function CustomerSuggestionItem({ storeSlug, product, blocked, onAdd, onProduct, compact = false }: {
  storeSlug: string; product: StoreProduct; blocked: boolean; compact?: boolean;
  onAdd: (product: StoreProduct) => void; onProduct: (id: number) => void;
}) {
  const href = customerPath(storeSlug, String(product.productId));
  return <article className={`customer-suggestion${compact ? ' is-compact' : ''}`} data-product-id={product.productId}>
    <a className="customer-suggestion-image" href={href} onClick={spaLink(() => onProduct(product.productId))} tabIndex={-1} aria-hidden="true">
      <ProductImage src={product.imageUrl} name={product.name} /></a>
    <div className="customer-suggestion-copy">
      <h3><a href={href} onClick={spaLink(() => onProduct(product.productId))}>{product.name}</a></h3>
      <p className="customer-reco-price"><strong>{money(product.sellingPrice)}</strong> / {unitLabel(product.unit)}</p>
      <p className="customer-reco-stock">{availabilityText(product)}</p>
    </div>
    <button type="button" className="customer-suggestion-add" disabled={blocked || product.availability !== 'AVAILABLE'}
      onClick={() => onAdd(product)} aria-label={`Thêm ${product.name} vào giỏ`}><Plus size={16} aria-hidden="true" />Thêm</button>
  </article>;
}

