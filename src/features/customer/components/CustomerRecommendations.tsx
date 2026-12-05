import type { ReactNode } from 'react';
import type { Placement, StoreHome, StoreProduct } from '../customer.types';
import { formatCustomerMoney as money } from '../customerMoney';
import { ProductImage } from './CustomerMedia';
import '../customer-shopping.css';

const labels = {
  BANNER: { title: 'Tiêu điểm cửa hàng' },
  BUNDLE: { title: 'Gói sản phẩm' },
  CROSS_SELL: { title: 'Gợi ý kết hợp' },
  FBT: { title: 'Thường được mua cùng' },
};
const englishLabels = { BANNER: 'In the spotlight', BUNDLE: 'Shop together', CROSS_SELL: 'Pairs well with', FBT: 'Often bought together' };

// F09 is the only authority on visibility and order. Never rank, truncate, or reconstruct
// recommendations from catalogue data. An empty BUNDLE is still a visible placement.
export function CustomerRecommendations({ home, card, spotlightCard, onProduct, onStore, onBundle, blocked = false, english = true, onlyBundles = false, spotlight = false }: {
  home: StoreHome; card: (product: StoreProduct) => ReactNode;
  spotlightCard?: (product: StoreProduct) => ReactNode;
  onProduct: (id: number) => void; onStore?: () => void;
  onBundle?: (placement: Placement) => void; blocked?: boolean; english?: boolean; onlyBundles?: boolean; spotlight?: boolean;
}) {
  const zoneTitle = (name: string) => english ? englishLabels[name as keyof typeof englishLabels] ?? 'More from this store' : labels[name as keyof typeof labels]?.title ?? 'Gợi ý từ cửa hàng';
  return <div className="customer-recommendations" data-store={home.store.storeSlug}>
    {home.zones.map((zone, index) => zone.placements.length > 0 && (!onlyBundles || zone.name === 'BUNDLE') && <section key={`${zone.name}/${index}`}
      className="customer-zone" data-zone={zone.name} aria-label={`${zoneTitle(zone.name)} — ${home.store.name}`}>
      <div className="customer-zone-heading"><div>
        <h3>{zoneTitle(zone.name)}</h3></div>
      </div>
      <div className="customer-zone-blocks">{zone.placements.map((placement, placementIndex) => {
        const allUnavailable = placement.products.every(product => product.availability !== 'AVAILABLE');
        return <article key={placement.blockNo} className={`customer-placement customer-placement-${placement.type.toLowerCase()}`}
          data-placement={placement.blockNo} data-position={placement.startPosition} data-type={placement.type}>
          {placement.type === 'BUNDLE' ? <>
            <div className="customer-bundle-products">{placement.products.map(product => <button key={product.productId}
              className="customer-bundle-product" data-product-id={product.productId} onClick={() => onProduct(product.productId)}>
              <span className="customer-bundle-image"><ProductImage src={product.imageUrl} name={product.name} /></span>
              <span><strong>{product.name}</strong><span className="customer-bundle-price">{money(product.sellingPrice)}</span>
                {product.availability === 'OUT_OF_STOCK' && <span className="customer-stock-out">{english ? 'Out of stock' : 'Hết hàng'}</span>}</span>
            </button>)}</div>
            {placement.products.length === 0 && <p className="customer-empty-note">{english ? 'Currently unavailable.' : 'Gói tạm hết hàng.'}</p>}
            {placement.products.some(product => product.availability === 'OUT_OF_STOCK') && !allUnavailable && <p className="customer-empty-note">{english ? 'Only available items can be added.' : 'Chỉ thêm sản phẩm còn hàng.'}</p>}
            <div className="customer-bundle-footer"><span>{placement.products.length} {english ? 'items' : 'sản phẩm'}</span>
              {onBundle ? <button className="customer-button" disabled={blocked || !placement.bundleKey || allUnavailable} onClick={() => onBundle(placement)}>
                {english ? (!placement.products.length || !placement.bundleKey ? 'Unavailable' : allUnavailable ? 'Out of stock' : 'Add bundle to cart') : (!placement.products.length || !placement.bundleKey ? 'Gói chưa khả dụng' : allUnavailable ? 'Gói tạm hết hàng' : 'Thêm gói vào giỏ')}</button>
                : <button className="customer-button" onClick={onStore}>{english ? 'Shop this collection' : 'Xem gói tại cửa hàng'}</button>}
            </div>
          </> : placement.type === 'BANNER' && spotlightCard ? <div className="customer-hot-products">{placement.products.map(product => <div className="customer-hot-product" key={product.productId}><span className="customer-hot-badge">{english ? 'Featured' : 'Nổi bật'}</span>{spotlightCard(product)}</div>)}</div> : placement.type === 'BANNER' ? <div className="customer-banner-products">{placement.products.map((product, productIndex) => <div key={product.productId} data-product-id={product.productId} className={`customer-banner-product${spotlight && placementIndex === 0 && productIndex === 0 ? ' customer-banner-product-lead' : ''}`}>
            <div className="customer-banner-copy">
              {spotlight && placementIndex === 0 && productIndex === 0 && <span className="customer-spotlight-badge">{english ? 'Featured pick' : 'Sản phẩm nổi bật'}</span>}
              <h4>{product.name}</h4>
              <strong className="customer-banner-price">{money(product.sellingPrice)}</strong>
              <button className="customer-button customer-button-light" onClick={() => onProduct(product.productId)}>{english ? 'View product' : 'Xem sản phẩm'}</button></div>
            <button className="customer-banner-image" aria-label={`${english ? 'View' : 'Xem'} ${product.name}`} onClick={() => onProduct(product.productId)}><ProductImage src={product.imageUrl} name={product.name} /></button>
          </div>)}</div> : <div className="customer-recommendation-grid">{placement.products.map(card)}</div>}
        </article>;
      })}</div>
    </section>)}
  </div>;
}

export function CustomerDefaultCatalog({ home, card, english = true }: { home: StoreHome; card: (product: StoreProduct) => ReactNode; english?: boolean }) {
  return <div className="customer-default-catalog">{home.catalog.map((group, index) => <section key={`${group.categoryId}/${index}`} className="customer-catalog-category" data-category={group.categoryId ?? 'uncategorized'}>
    <div className="customer-zone-heading"><h3>{group.name}</h3><span>{group.products.length} {english ? 'products' : 'sản phẩm'}</span></div>
    <div className="customer-recommendation-grid">{group.products.map(card)}</div>
  </section>)}</div>;
}
