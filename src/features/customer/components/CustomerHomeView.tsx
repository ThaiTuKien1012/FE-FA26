import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, Search, Sparkles, Store, X } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import type { StoreProduct } from '../customer.types';
import { homeSavedKey } from '../customerHomeModel';
import { customerPath } from '../customerRoutes';
import { useCustomerHome } from '../hooks/useCustomerHome';
import { CustomerHeader } from './CustomerHeader';
import { CustomerRefreshButton } from './CustomerRefreshButton';
import { CustomerStoreLogo } from './CustomerStoreLogo';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerRecommendations } from './CustomerRecommendations';
import { homeHighlightSections } from '../customerHighlights';
import { StoreImage } from './CustomerMedia';
import { containerClass, ProductCard, SectionHeading } from './CustomerCommerce';
import { type CustomerNavigation, StoreMessage } from './CustomerStorefrontView';
import '../customer-shopping.css';

type Props = CustomerNavigation & { onProduct: (storeSlug: string, productId: number) => void };
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });

export function CustomerHomeView({ user, onLogin, onHome, onStore, onProfile, onLogout, onProduct, onCart }: Props) {
  const home = useCustomerHome();
  const { model, filter, saved, visible, filtered } = home;
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);
  const stores = model?.stores ?? [];
  const highlights = homeHighlightSections(model?.storefronts ?? []);
  const campaigns = model?.storefronts.filter(item => item.home?.fallbackType === null && item.home.zones.some(zone => zone.placements.length)) ?? [];
  const card = (slug: string, storeName: string, product: StoreProduct) => <ProductCard key={product.productId}
    product={product} storeLabel={storeName} saved={saved.includes(`${slug}/${product.productId}`)} quantity={0}
    onSave={() => home.toggleSaved(`${slug}/${product.productId}`)} onOpen={() => onProduct(slug, product.productId)} />;

  return <div className="customer-shopping customer-home" lang="vi">
    <a className="customer-skip" href="#fm-main">Chuyển đến nội dung chính</a>
    <CustomerHeader query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} savedCount={saved.length}
      savedOnly={filter.savedOnly} toggleSavedOnly={() => { home.toggleSavedOnly(); scrollTo('fm-products'); }} cartCount={null}
      openCart={onCart} onLogin={onLogin} onHome={onHome} showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Điều hướng chính">
      {[['Đề xuất từ cửa hàng', 'fm-recommendations'], ['Sản phẩm', 'fm-products'], ['Cửa hàng', 'fm-stores']].map(([label, id]) =>
        <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>)}
      <span>Mỗi lựa chọn, một cửa hàng quen.</span>
    </nav></div>
    <main id="fm-main">
      <div className={`${containerClass} flex justify-end`}><CustomerRefreshButton loading={home.loading} onRefresh={home.reload} /></div>
      <section className={`${containerClass} customer-hero`} aria-labelledby="home-title">
        <div className="customer-hero-copy"><span className="customer-eyebrow"><Sparkles size={14} /> LỰA CHỌN TỪ CỬA HÀNG</span>
          <h1 id="home-title">Khám phá hôm nay.<br /><em>Chọn điều bạn thích.</em></h1>
          <p>Gói sản phẩm, những món hợp nhau và các lựa chọn nổi bật từ những cửa hàng bạn yêu thích.</p>
          <div className="customer-hero-actions"><button className="customer-button customer-button-light" onClick={() => scrollTo('fm-stores')}>Xem cửa hàng<ArrowUpRight size={18} /></button>
            <button className="customer-text-button" onClick={() => scrollTo(campaigns.length ? 'fm-recommendations' : 'fm-products')}>Khám phá sản phẩm<ArrowRight size={16} /></button></div>
          <div className="customer-hero-note"><span>01 — Khám phá</span><span>02 — Chọn món</span><span>03 — Thêm vào giỏ</span></div>
        </div>
        <div className="customer-hero-art" aria-hidden="true"><img src="/images/customer-home/fresh/grocery-basket.png" alt="" /><span className="customer-hero-stamp">Một nơi.<br />Nhiều lựa chọn.</span></div>
      </section>
      {home.loading && <div className={`${containerClass} customer-loading`} role="status">Đang tải cửa hàng và các lựa chọn dành cho bạn…</div>}
      {home.error && <div className={containerClass}><StoreMessage text={home.error.message} retry={home.reload} /></div>}
      {model && <>
        <section id="fm-recommendations" className="customer-discover-section" aria-labelledby="fm-recommendations-title"><div className={containerClass}>
          <div className="customer-section-heading"><div><span className="customer-eyebrow">ĐƯỢC CHỌN CHO BẠN</span><h2 id="fm-recommendations-title">Đề xuất từ cửa hàng</h2><p>Khám phá trọn vẹn những lựa chọn đang được cửa hàng giới thiệu.</p></div><Sparkles className="customer-heading-icon" size={32} /></div>
          {model.failedStores > 0 && <div className="customer-notice" role="status">Một số nội dung cửa hàng chưa tải được. <button onClick={home.reload}>Thử lại</button></div>}
          {!campaigns.length && <p className="customer-empty-note">Cửa hàng chưa có đề xuất đang hiển thị. Bạn vẫn có thể khám phá sản phẩm bên dưới.</p>}
          {campaigns.map(({ store, home: storeHome }) => <div className="customer-store-recommendations" key={store.storeSlug}>
            <div className="customer-campaign-heading"><CustomerStoreLogo store={storeHome!.store} className="size-11 rounded-xl" /><div><h2>{store.name}</h2><p>{storeHome!.campaignName ?? 'Lựa chọn từ cửa hàng'}</p></div>
              <button className="customer-text-button" onClick={() => onStore(store.storeSlug)}>Vào cửa hàng<ArrowUpRight size={17} /></button></div>
            <CustomerRecommendations home={storeHome!} card={product => card(store.storeSlug, store.name, product)}
              onProduct={id => onProduct(store.storeSlug, id)} onStore={() => onStore(store.storeSlug)} />
          </div>)}
        </div></section>
        {model && model.featured.length > 0 && <section id="fm-featured" className={`${containerClass} py-8`} aria-labelledby="fm-featured-title">
          <SectionHeading id="fm-featured-title" title="Sản phẩm nổi bật" />
          <div className="grid grid-cols-4 gap-4 max-[800px]:grid-cols-3 max-[580px]:grid-cols-2 max-[580px]:gap-2">
            {model.featured.map(product => {
              const key = homeSavedKey(product);
              return <ProductCard key={key} product={product} storeLabel={product.storeName} quantity={0}
                productHref={customerPath(product.storeSlug, String(product.productId))}
                saved={saved.includes(key)} onSave={() => home.toggleSaved(key)} onOpen={() => onProduct(product.storeSlug, product.productId)} />;
            })}
          </div>
        </section>}
        <section id="fm-stores" className={`${containerClass} customer-stores-section`} aria-labelledby="fm-stores-title">
          <div className="customer-section-heading"><div><span className="customer-eyebrow">GHÉ CỬA HÀNG</span><h2 id="fm-stores-title">Cửa hàng của bạn</h2></div><span>{stores.length} cửa hàng</span></div>
          {!stores.length && <p className="customer-empty-note">Chưa có cửa hàng đang hoạt động.</p>}
          <div className="customer-store-grid">{stores.map(store => <button key={store.storeSlug} onClick={() => onStore(store.storeSlug)} className="home-store-card customer-store-card" aria-label={`Đến ${store.name}`}>
            <div className="customer-store-cover"><StoreImage src={store.bannerUrl} alt={`Ảnh bìa ${store.name}`} className="size-full object-cover" fallback={<Store size={34} />} /></div>
            <div className="customer-store-copy"><CustomerStoreLogo store={store} className="size-12 rounded-xl" /><div><strong>{store.name}</strong><p>{store.productCount === null ? 'Khám phá cửa hàng' : `${store.productCount} sản phẩm`}</p></div><ArrowUpRight size={18} /></div>
          </button>)}</div>
        </section>
        <CustomerHighlights id="fm-highlights" sections={highlights} card={product => card(product.storeSlug, product.storeName, product)} />
        <section id="fm-products" className={`${containerClass} customer-products-section`} aria-labelledby="fm-products-title">
          <div className="customer-section-heading"><div><span className="customer-eyebrow">THÊM LỰA CHỌN CHO BẠN</span><h2 id="fm-products-title">{filter.savedOnly ? 'Sản phẩm đã lưu' : 'Sản phẩm từ các cửa hàng'}</h2></div><span>{filtered.length} sản phẩm</span></div>
          <div className="customer-filters"><label>Cửa hàng<select aria-label="Lọc cửa hàng" value={filter.storeSlug ?? ''} onChange={event => home.setStore(event.target.value || null)}><option value="">Tất cả cửa hàng</option>{stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}</select></label>
            <button className="customer-text-button" aria-pressed={filter.savedOnly} onClick={home.toggleSavedOnly}>{filter.savedOnly ? 'Xem mọi sản phẩm' : `Sản phẩm đã lưu (${saved.length})`}</button>
            {(home.hasFilters || filter.category) && <button className="customer-text-button" onClick={home.reset}><X size={15} />Xóa bộ lọc</button>}
          </div>
          <div className="fm-products-grid customer-product-grid">{visible.map(product => card(product.storeSlug, product.storeName, product))}</div>
          {!filtered.length && <div className="customer-empty-state"><Search size={30} /><h3>{home.products.length === 0 ? 'Chưa có sản phẩm để hiển thị' : filter.savedOnly ? 'Chưa có sản phẩm đã lưu' : 'Không tìm thấy sản phẩm'}</h3><p>Thử từ khóa khác hoặc đổi bộ lọc.</p><button className="customer-button" onClick={home.reset}>Xem tất cả sản phẩm</button></div>}
          {home.hasMore && <button className="customer-button customer-load-more" onClick={home.showMore}>Xem thêm sản phẩm<ArrowRight size={16} /></button>}
        </section>
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>Khám phá cửa hàng. Chọn món bạn thích.</p><button onClick={onCart}>Đến giỏ hàng<ArrowUpRight size={16} /></button></div></footer>
  </div>;
}
