import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { StoreProduct } from '../customer.types';
import { englishUnitLabel, unitLabel } from '../data/customerLocale';
import { CustomerCardPrice, CustomerWasPrice } from './CustomerCardPrice';
import { ProductImage } from './CustomerMedia';
import '../customer-shopping.css';
import '../customer-cards.css';

export const containerClass = 'mx-auto w-[calc(100%_-_80px)] max-w-[1280px] max-[1100px]:w-[calc(100%_-_56px)] max-[800px]:w-[calc(100%_-_40px)] max-[580px]:w-[calc(100%_-_32px)]';

type PillButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { compact?: boolean; fullWidth?: boolean };
export function PillButton({ children, compact = false, fullWidth = false, className = '', ...props }: PillButtonProps) {
  return (
    <button {...props} className={`fm-pill-button inline-flex items-center whitespace-nowrap rounded-full border-0 bg-[#088178] font-medium text-white hover:bg-[#06685f] ${fullWidth ? 'w-full justify-between' : 'justify-center'} ${compact ? 'min-h-[29px] gap-[15px] py-1 pr-[5px] pl-3 text-[9px] max-[580px]:min-h-6 max-[580px]:gap-2 max-[580px]:py-[3px] max-[580px]:pr-1 max-[580px]:pl-[9px] max-[580px]:text-[7px]' : 'min-h-9 gap-[18px] py-[6px] pr-[7px] pl-[17px] text-[10px] max-[580px]:min-h-[30px] max-[580px]:gap-[13px] max-[580px]:py-1 max-[580px]:pr-[5px] max-[580px]:pl-3 max-[580px]:text-[8px]'} ${className}`}>
      {children}
      <span className={`flex shrink-0 items-center justify-center rounded-full bg-white text-[#088178] ${compact ? 'size-[21px] max-[580px]:size-[18px]' : 'size-[25px] max-[580px]:size-[22px]'}`}><ArrowUpRight size={16} /></span>
    </button>
  );
}

export function SectionHeading({ id, title, children }: { id?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="fm-section-heading mb-[22px] flex items-center justify-between gap-[18px] max-[580px]:mb-[17px] max-[580px]:gap-[10px]">
      <h2 id={id} className="m-0 text-[29px] leading-[1.25] font-[650] tracking-[-1.1px] max-[800px]:text-[26px] max-[580px]:text-[23px] max-[580px]:tracking-[-0.9px]">{title}</h2>
      {children}
    </div>
  );
}

// `onAdd` is absent on the customer home: a cart belongs to one Store, so the home card opens the
// product in its Store instead of adding it. `storeLabel` names that Store.
export function ProductCard({ product, quantity, onOpen, onAdd, blocked, storeLabel, productHref, showAvailability, iconOnlyAdd = false, showQuantityBadge = true, english = true, note, keepFocusable = false }: {
  product: StoreProduct; quantity: number;
  onOpen: () => void; onAdd?: () => void; blocked?: boolean; storeLabel?: string;
  productHref?: string;
  showAvailability?: boolean;
  iconOnlyAdd?: boolean;
  showQuantityBadge?: boolean;
  english?: boolean;
  /** Why this product is shown, under its name. */
  note?: string;
  /** Keeps a blocked Add button focusable (the cart is saving), so keyboard focus is not lost. */
  keepFocusable?: boolean;
}) {
  const unavailable = product.availability !== 'AVAILABLE';
  const name = productHref ? <a href={productHref} onClick={event => {
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onOpen();
  }}>{product.name}</a> : <button type="button" onClick={onOpen}>{product.name}</button>;
  return (
    <article data-product-id={product.productId} className={`fm-product${product.promotion ? ' is-offer' : ''}`}>
      <div className="fm-product-picture">
        <button type="button" className="fm-picture-button" onClick={onOpen} aria-label={`${english ? 'View' : 'Xem'} ${product.name}`}>
          <ProductImage src={product.imageUrl} name={product.name} english={english} />
        </button>
      </div>
      <div className="fm-product-copy">
        {product.category?.name && <div className="fm-product-brand">{product.category.name}</div>}
        {storeLabel && <div className="fm-product-store">{english ? 'From' : 'Bán tại'} {storeLabel}</div>}
        <h3>{name}</h3>
        {note && <p className="fm-product-reason">{note}</p>}
        {showAvailability && <p className="fm-product-stock">{english ? (unavailable ? 'Out of stock' : 'In stock') : (unavailable ? 'Hết hàng' : 'Còn hàng')}</p>}
        <div className="fm-product-buy">
          <CustomerWasPrice offer={product.promotion} />
          <div className="fm-product-line">
            <CustomerCardPrice product={product} unit={english ? englishUnitLabel(product.unit) : unitLabel(product.unit)} />
            {onAdd ? <button type="button" className="fm-add-cart" disabled={unavailable || (blocked && !keepFocusable)} aria-disabled={blocked && keepFocusable && !unavailable ? true : undefined} onClick={blocked ? undefined : onAdd}
              aria-label={iconOnlyAdd ? `${unavailable ? (english ? 'Out of stock' : 'Hết hàng') : (english ? 'Add to cart' : 'Thêm vào giỏ')} ${product.name}` : showAvailability ? (english ? `Add ${product.name} to cart` : `Thêm ${product.name} vào giỏ`) : (english ? 'Add to cart' : 'Thêm vào giỏ')}>
              {unavailable ? (english ? 'Out of stock' : 'Hết hàng') : (english ? 'Add' : 'Thêm')}
              {quantity > 0 && showQuantityBadge !== false && <span className="fm-in-cart">{quantity}</span>}
            </button> : <button type="button" className="fm-view-product" onClick={onOpen}>{english ? (unavailable ? 'Out of stock · View' : 'View product') : (unavailable ? 'Hết hàng · Xem sản phẩm' : 'Xem sản phẩm')}</button>}
          </div>
        </div>
      </div>
    </article>
  );
}
