import type { ReactNode } from 'react';
import { ArrowUpRight, Layers3, Package, Plus, ShoppingBag, Sparkles } from 'lucide-react';
import type { Placement, StoreHome, StoreProduct } from '../customer.types';
import { formatCustomerMoney as money } from '../customerMoney';
import { ProductImage } from './CustomerMedia';
import '../customer-shopping.css';

const labels = {
  BANNER: { title: 'Tiêu điểm cửa hàng', subtitle: 'Những sản phẩm cửa hàng muốn giới thiệu đến bạn.', icon: Sparkles },
  BUNDLE: { title: 'Gói sản phẩm', subtitle: 'Chọn những sản phẩm được cửa hàng kết hợp trong cùng một gói.', icon: Package },
  CROSS_SELL: { title: 'Gợi ý kết hợp', subtitle: 'Thêm lựa chọn để hoàn thiện giỏ hàng của bạn.', icon: Plus },
  FBT: { title: 'Thường được mua cùng', subtitle: 'Khám phá những sản phẩm thường được chọn cùng nhau.', icon: Layers3 },
};

// F09 is the only authority on visibility and order. Never rank, truncate, or reconstruct
// recommendations from catalogue data. An empty BUNDLE is still a visible placement.
export function CustomerRecommendations({ home, card, onProduct, onStore, onBundle, blocked = false }: {
  home: StoreHome; card: (product: StoreProduct) => ReactNode;
  onProduct: (id: number) => void; onStore?: () => void;
  onBundle?: (placement: Placement) => void; blocked?: boolean;
}) {
  return <div className="customer-recommendations" data-store={home.store.storeSlug}>
    {home.zones.map((zone, index) => zone.placements.length > 0 && <section key={`${zone.name}/${index}`}
      className="customer-zone" data-zone={zone.name} aria-label={`${labels[zone.name as keyof typeof labels]?.title ?? 'Gợi ý từ cửa hàng'} — ${home.store.name}`}>
      <div className="customer-zone-heading"><div><span className="customer-eyebrow">ĐƯỢC CỬA HÀNG LỰA CHỌN</span>
        <h3>{labels[zone.name as keyof typeof labels]?.title ?? 'Gợi ý từ cửa hàng'}</h3>
        <p>{labels[zone.name as keyof typeof labels]?.subtitle}</p></div>
        {(() => { const Icon = labels[zone.name as keyof typeof labels]?.icon ?? Sparkles; return <span className="customer-zone-symbol"><Icon size={24} /></span>; })()}
      </div>
      <div className="customer-zone-blocks">{zone.placements.map(placement => {
        const allUnavailable = placement.products.every(product => product.availability !== 'AVAILABLE');
        return <article key={placement.blockNo} className={`customer-placement customer-placement-${placement.type.toLowerCase()}`}
          data-placement={placement.blockNo} data-position={placement.startPosition} data-type={placement.type}>
          {placement.type === 'BUNDLE' ? <>
            <div className="customer-bundle-intro"><span className="customer-bundle-badge"><ShoppingBag size={16} />Chọn cùng nhau</span>
              <h4>{placement.products.map(product => product.name).join(' + ') || 'Gói sản phẩm tạm thời chưa có mặt hàng'}</h4>
              <p>{home.store.name}</p></div>
            <div className="customer-bundle-products">{placement.products.map(product => <button key={product.productId}
              className="customer-bundle-product" data-product-id={product.productId} onClick={() => onProduct(product.productId)}>
              <span className="customer-bundle-image"><ProductImage src={product.imageUrl} name={product.name} /></span>
              <span><strong>{product.name}</strong><span className="customer-bundle-price">{money(product.sellingPrice)}</span>
                <span className={product.availability === 'AVAILABLE' ? 'customer-stock' : 'customer-stock-out'}>{product.availability === 'AVAILABLE' ? 'Còn hàng' : 'Hết hàng'}</span></span>
            </button>)}</div>
            {placement.products.length === 0 && <p className="customer-empty-note">Hiện chưa có sản phẩm được hiển thị trong gói.</p>}
            {placement.products.some(product => product.availability === 'OUT_OF_STOCK') && <p className="customer-empty-note">Một số sản phẩm hết hàng. Giỏ hàng chỉ nhận số lượng có thể thêm.</p>}
            <div className="customer-bundle-footer"><span>{placement.products.length} sản phẩm hiển thị</span>
              {onBundle ? <button className="customer-button" disabled={blocked || !placement.bundleKey || allUnavailable} onClick={() => onBundle(placement)}>
                <ShoppingBag size={16} />{!placement.products.length || !placement.bundleKey ? 'Gói chưa khả dụng' : allUnavailable ? 'Gói tạm hết hàng' : 'Thêm gói vào giỏ'}</button>
                : <button className="customer-button" onClick={onStore}>Xem gói tại cửa hàng<ArrowUpRight size={16} /></button>}
            </div>
          </> : placement.type === 'BANNER' ? <div className="customer-banner-products">{placement.products.map(product => <div key={product.productId} data-product-id={product.productId} className="customer-banner-product">
            <div className="customer-banner-copy"><span className="customer-eyebrow">KHÁM PHÁ TẠI {home.store.name}</span>
              <h4>{product.name}</h4>{product.description && <p>{product.description}</p>}
              <strong className="customer-banner-price">{money(product.sellingPrice)}</strong>
              <button className="customer-button customer-button-light" onClick={() => onProduct(product.productId)}>Khám phá sản phẩm<ArrowUpRight size={16} /></button></div>
            <button className="customer-banner-image" aria-label={`Xem ${product.name}`} onClick={() => onProduct(product.productId)}><ProductImage src={product.imageUrl} name={product.name} /></button>
          </div>)}</div> : <div className="customer-recommendation-grid">{placement.products.map(card)}</div>}
        </article>;
      })}</div>
    </section>)}
  </div>;
}

export function CustomerDefaultCatalog({ home, card }: { home: StoreHome; card: (product: StoreProduct) => ReactNode }) {
  return <div className="customer-default-catalog">{home.catalog.map((group, index) => <section key={`${group.categoryId}/${index}`} className="customer-catalog-category" data-category={group.categoryId ?? 'uncategorized'}>
    <div className="customer-zone-heading"><h3>{group.name}</h3><span>{group.products.length} sản phẩm</span></div>
    <div className="customer-recommendation-grid">{group.products.map(card)}</div>
  </section>)}</div>;
}
