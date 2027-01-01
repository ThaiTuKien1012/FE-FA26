import { useTranslate } from '../../../i18n/LanguageProvider';
import type { Translate } from '../../../i18n/translate';
import type { MouseEvent, ReactNode } from 'react';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import type { BundleComponent, PlacedProduct, Placement, StoreProduct } from '../customer.types';
import { customerBundleOffer, customerBundlePrice, useCustomerMoney } from '../customerMoney';
import type { AuthUser } from '../../../services/authService';
import { placementInteractionSource, recordCustomerInteraction, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerPath } from '../customerRoutes';
import { CustomerCardPrice, CustomerWasPrice } from './CustomerCardPrice';
import { ProductImage, StoreImage, IndustryIcon } from './CustomerMedia';
import '../customer-recommendations.css';
import '../customer-cards.css';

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
export function comboTitle(products: StoreProduct[], t: Translate) {
  return products.map(product => product.name).join(' + ') || t('combo.fallbackName');
}

/** One active BUNDLE block, with the products and prices returned by the Store. */
export function CustomerComboCard({ storeSlug, placement, user, blocked, headingLevel = 3, onAdd, onOpen, onProduct, feedback }: {
  storeSlug: string; placement: Placement; user?: AuthUser | null; blocked: boolean; headingLevel?: 3 | 4;
  onAdd: (placement: Placement) => void; onOpen: OpenCustomerBundle; onProduct: OpenCustomerProduct; feedback?: ReactNode;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const products = placement.products;
  const source = placementInteractionSource(storeSlug, placement);
  const available = products.filter(product => product.availability === 'AVAILABLE').length;
  const total = customerBundlePrice(placement);
  const offer = customerBundleOffer(placement);
  const title = comboTitle(products, t);
  const Heading = headingLevel === 3 ? 'h3' : 'h4';
  const addLabel = t(!placement.bundleKey ? 'combo.unavailable' : available === 0 ? 'combo.outOfStock' : user ? 'combo.add' : 'combo.signInToAdd');
  return <article className="customer-combo-card" data-store={storeSlug} data-placement={placement.blockNo} data-combo={placement.blockNo} aria-label={t('combo.label', { name: title })}>
    <div className="customer-combo-card-body">
      <Heading>{title}</Heading>
      <p className="customer-combo-card-count">{t('common.productCount', { count: products.length })} · {available === 0 ? t('combo.partOutOfStock') : available === products.length ? t('combo.allInStock') : t('combo.someInStock', { available, total: products.length })}</p>
      <ul className="customer-combo-card-items">{products.map(product => {
        const href = customerPath(storeSlug, String(product.productId));
        const productSource = placementInteractionSource(storeSlug, placement, product.productId);
        return <li key={product.productId} data-product-id={product.productId}>
          <a href={href} onClick={spaLink(() => onProduct(product.productId, productSource), () => recordCustomerInteraction(user, 'CLICK', productSource))}>
            <span className="customer-combo-card-photo"><StoreImage src={product.imageUrl} alt="" className="customer-combo-card-img" fallback={<IndustryIcon size={22} />} /></span>
            <span className="customer-combo-card-product">
              {/* Adding a combo puts one of each in-stock product in the cart. */}
              <span>{product.availability === 'AVAILABLE' && '1 × '}{product.name}</span>
              {product.availability !== 'AVAILABLE' && <small>{t('combo.partOutOfStock')}</small>}
            </span>
          </a>
          <span className="customer-combo-card-price">{money(product.sellingPrice)}</span>
        </li>;
      })}</ul>
      {available > 0 && available < products.length && <p className="customer-reco-note">{t('combo.onlyInStock')}</p>}
      <div className="customer-combo-card-sum">
        <CustomerWasPrice offer={offer} />
        <p className="customer-combo-card-total"><span>{t('combo.total')}</span><strong>{money(total)}</strong></p>
      </div>
      <div className="customer-combo-card-actions">
        <button type="button" className="customer-reco-primary" disabled={!placement.bundleKey || available === 0 || (Boolean(user) && blocked)} onClick={() => {
          recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
          onAdd(placement);
        }}>
          <ShoppingBag size={17} aria-hidden="true" />{addLabel}</button>
        <a className="customer-reco-secondary" href={comboPath(storeSlug, placement.blockNo)} onClick={spaLink(() => onOpen(placement.blockNo, source), () => recordCustomerInteraction(user, 'CLICK', source))}>
          {t('combo.viewDetails')}<span className="sr-only">: {title}</span></a>
      </div>
      {feedback}
    </div>
  </article>;
}

/** Server result of one whole-bundle add: each component's requested and added quantity (added 0 = skipped). */
export function CustomerBundleResult({ components, products }: { components: BundleComponent[]; products: StoreProduct[] }) {
  const t = useTranslate();
  const name = (id: number) => products.find(product => product.productId === id)?.name ?? t('common.productNumber', { id });
  return <ul className="customer-bundle-result" aria-label={t('combo.results')}>{components.map(item =>
    <li key={item.productId} data-added={item.added}>{t(item.added > 0 ? 'combo.added' : 'combo.skipped', { name: name(item.productId), added: item.added, requested: item.requested })}</li>)}</ul>;
}

/** Compact, keyboard-scrollable rail of suggestions; each item has its own add button. */
export function CustomerSuggestionRail({ id, title, storeSlug, products, user, blocked, busy, onAdd, onProduct }: {
  id: string; title: string; storeSlug: string; products: PlacedProduct[]; user?: AuthUser | null; blocked: boolean; busy?: boolean;
  onAdd: (product: StoreProduct) => void; onProduct: OpenCustomerProduct;
}) {
  if (!products.length) return null;
  return <section className="customer-suggestions" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    <ul className="customer-suggestion-rail" tabIndex={0} aria-label={title}>{products.map(({ product, placement }) =>
      <li key={product.productId}><CustomerSuggestionItem storeSlug={storeSlug} product={product} placement={placement} user={user} blocked={blocked} busy={busy} onAdd={onAdd} onProduct={onProduct} /></li>)}</ul>
  </section>;
}

export function CustomerSuggestionItem({ storeSlug, product, placement, user, blocked, busy, onAdd, onProduct, compact = false }: {
  storeSlug: string; product: StoreProduct; placement: Placement; user?: AuthUser | null; blocked: boolean; busy?: boolean; compact?: boolean;
  onAdd: (product: StoreProduct) => void; onProduct: OpenCustomerProduct;
}) {
  const t = useTranslate();
  const href = customerPath(storeSlug, String(product.productId));
  const source = placementInteractionSource(storeSlug, placement, product.productId);
  const open = spaLink(() => onProduct(product.productId, source), () => recordCustomerInteraction(user, 'CLICK', source));
  return <article className={`customer-suggestion${compact ? ' is-compact' : ''}${product.promotion ? ' is-offer' : ''}`} data-product-id={product.productId}>
    <a className="customer-suggestion-image" href={href} onClick={open} tabIndex={-1} aria-hidden="true">
      <ProductImage src={product.imageUrl} name={product.name} /></a>
    <div className="customer-suggestion-copy">
      <h3><a href={href} onClick={open}>{product.name}</a></h3>
      <CustomerWasPrice offer={product.promotion} />
      <CustomerCardPrice product={product} />
      <p className="customer-reco-stock">{t(product.availability === 'AVAILABLE' ? 'common.inStock' : 'combo.partOutOfStock')}</p>
    </div>
    <button type="button" className="customer-suggestion-add" disabled={blocked || product.availability !== 'AVAILABLE'} aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) return;
        recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
        onAdd(product);
      }} aria-label={t('product.addNamed', { name: product.name })}>{t('common.add')}</button>
  </article>;
}
