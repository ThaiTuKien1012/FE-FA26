import { useTranslate } from '../../../i18n/LanguageProvider';
import type { StoreProduct } from '../customer.types';
import { CustomerCardPrice, CustomerWasPrice } from './CustomerCardPrice';
import { ProductImage } from './CustomerMedia';
import '../customer-shopping.css';
import '../customer-cards.css';

export const containerClass = 'mx-auto w-[calc(100%_-_80px)] max-w-[1280px] max-[1100px]:w-[calc(100%_-_56px)] max-[800px]:w-[calc(100%_-_40px)] max-[580px]:w-[calc(100%_-_32px)]';

// `onAdd` is absent on the customer home: a cart belongs to one Store, so the home card opens the
// product in its Store instead of adding it. `storeLabel` names that Store.
export function ProductCard({ product, quantity, onOpen, onAdd, blocked, storeLabel, productHref, showAvailability, iconOnlyAdd = false, showQuantityBadge = true, note, keepFocusable = false }: {
  product: StoreProduct; quantity: number;
  onOpen: () => void; onAdd?: () => void; blocked?: boolean; storeLabel?: string;
  productHref?: string;
  showAvailability?: boolean;
  iconOnlyAdd?: boolean;
  showQuantityBadge?: boolean;
  /** Why this product is shown, under its name. */
  note?: string;
  /** Keeps a blocked Add button focusable (the cart is saving), so keyboard focus is not lost. */
  keepFocusable?: boolean;
}) {
  const t = useTranslate();
  const unavailable = product.availability !== 'AVAILABLE';
  const name = productHref ? <a href={productHref} onClick={event => {
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onOpen();
  }}>{product.name}</a> : <button type="button" onClick={onOpen}>{product.name}</button>;
  return (
    <article data-product-id={product.productId} className={`fm-product${product.promotion ? ' is-offer' : ''}`}>
      <div className="fm-product-picture">
        <button type="button" className="fm-picture-button" onClick={onOpen} aria-label={t('product.view', { name: product.name })}>
          <ProductImage src={product.imageUrl} name={product.name} />
        </button>
      </div>
      <div className="fm-product-copy">
        {product.category?.name && <div className="fm-product-brand">{product.category.name}</div>}
        {storeLabel && <div className="fm-product-store">{t('product.from', { store: storeLabel })}</div>}
        <h3>{name}</h3>
        {note && <p className="fm-product-reason">{note}</p>}
        {showAvailability && <p className="fm-product-stock">{t(unavailable ? 'common.outOfStock' : 'common.inStock')}</p>}
        <div className="fm-product-buy">
          <CustomerWasPrice offer={product.promotion} />
          <div className="fm-product-line">
            <CustomerCardPrice product={product} />
            {onAdd ? <button type="button" className="fm-add-cart" disabled={unavailable || (blocked && !keepFocusable)} aria-disabled={blocked && keepFocusable && !unavailable ? true : undefined} onClick={blocked ? undefined : onAdd}
              aria-label={iconOnlyAdd ? t(unavailable ? 'product.outOfStockNamed' : 'product.addToCartNamed', { name: product.name }) : showAvailability ? t('product.addNamed', { name: product.name }) : t('common.addToCart')}>
              {t(unavailable ? 'common.outOfStock' : 'common.add')}
              {quantity > 0 && showQuantityBadge !== false && <span className="fm-in-cart">{quantity}</span>}
            </button> : <button type="button" className="fm-view-product" onClick={onOpen}>{t(unavailable ? 'product.outOfStockView' : 'product.viewProduct')}</button>}
          </div>
        </div>
      </div>
    </article>
  );
}
