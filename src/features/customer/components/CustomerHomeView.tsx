import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, PackageCheck, Store as StoreIcon, Tag } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import type { StoreProduct } from '../customer.types';
import { promoProducts, type HomeProduct } from '../customerHomeModel';
import { homeHighlightSections } from '../customerHighlights';
import { formatCustomerMoney } from '../customerMoney';
import { useCustomerHome } from '../hooks/useCustomerHome';
import { CustomerHeader } from './CustomerHeader';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerStoreLogo } from './CustomerStoreLogo';
import { CustomerHomeBundles } from './CustomerHomeBundles';
import { StoreImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
import { CUSTOMER_COPY } from '../data/customerLocale';
import '../customer-shopping.css';
import '../customer-freshora.css';

type Props = CustomerNavigation & { onProduct: (storeSlug: string, productId: number) => void; onBundle: (storeSlug: string, blockNo: number) => void };
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });

export function CustomerHomeView({ user, onLogin, onHome, onStore, onProfile, onLogout, onProduct, onBundle, onCart }: Props) {
  const home = useCustomerHome();
  const { model, filter, saved, visible, filtered } = home;
  const [menuOpen, setMenuOpen] = useState(false);
  const [bannerIndex, setBannerIndex] = useState(0);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);

  const stores = model?.stores ?? [];
  const banners = model?.featured ?? [];
  const activeBanner = banners.length ? banners[bannerIndex % banners.length] : null;
  const bundles = model?.storefronts.filter(item => item.home?.fallbackType === null && item.home.zones.some(zone => zone.name === 'BUNDLE' && zone.placements.some(placement => placement.products.length >= 2))) ?? [];
  const freshPicks = [...banners, ...(model?.products ?? [])].filter((product, index, all) =>
    product.imageUrl && product.availability === 'AVAILABLE' && all.findIndex(item => item.storeSlug === product.storeSlug && item.productId === product.productId) === index).slice(0, 4);
  const promoPicks = promoProducts((model?.products ?? []).filter(product => product.availability === 'AVAILABLE'));
  const card = (slug: string, storeName: string, product: StoreProduct) => <ProductCard key={`${slug}/${product.productId}`}
    product={product} storeLabel={storeName} saved={saved.includes(`${slug}/${product.productId}`)} quantity={0}
    onSave={() => home.toggleSaved(`${slug}/${product.productId}`)} onOpen={() => onProduct(slug, product.productId)} />;
  const homeCard = (product: HomeProduct) => card(product.storeSlug, product.storeName, product);
  const highlights = homeHighlightSections(model?.storefronts ?? []);

  return <div className="customer-shopping customer-home freshora-home" lang="vi">
    <a className="customer-skip" href="#fm-main">{CUSTOMER_COPY.skipToContent}</a>
    <CustomerHeader query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} savedCount={saved.length}
      savedOnly={filter.savedOnly} toggleSavedOnly={() => { home.toggleSavedOnly(); scrollTo('fm-products'); }} cartCount={null}
      openCart={onCart} onLogin={onLogin} onHome={onHome} showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Điều hướng chính">
      <div className={`freshora-nav-links ${menuOpen ? 'is-open' : ''}`}>
        {[['Mua sắm', 'fm-products'], ['Danh mục', 'fm-categories'], ['Tươi mới', 'fm-fresh'], ['Cửa hàng', 'fm-stores'], ...(bundles.length ? [['Mua cùng nhau', 'fm-bundles']] : [])].map(([label, id]) =>
          <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>)}
      </div>
      <span className="freshora-nav-note">Sản phẩm tươi từ các cửa hàng bạn yêu thích</span>
    </nav></div>
    <main id="fm-main">
      <section className={`${containerClass} freshora-shell freshora-hero`} aria-labelledby="home-title">
        <div className="freshora-hero-copy">
          <span className="freshora-hero-eyebrow">TƯƠI NGON MỖI NGÀY</span>
          <h1 id="home-title">Thực phẩm tươi<br />cho <em>mỗi ngày của bạn.</em></h1>
          <p>Khám phá sản phẩm từ các cửa hàng quanh bạn, tìm món yêu thích mới và làm mỗi ngày thêm tươi mới.</p>
          <div className="freshora-hero-actions">
            <button className="freshora-primary-button" onClick={() => scrollTo('fm-products')}>Mua ngay <ArrowRight size={18} aria-hidden="true" /></button>
            <button className="freshora-hero-secondary" onClick={() => scrollTo('fm-stores')}>{CUSTOMER_COPY.exploreStores} <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
          {activeBanner && <button className="freshora-featured-product" onClick={() => onProduct(activeBanner.storeSlug, activeBanner.productId)}>
            <span>NỔI BẬT TẠI {activeBanner.storeName}</span>
            <strong>{activeBanner.name}</strong>
            <span>{formatCustomerMoney(activeBanner.sellingPrice)} <ArrowRight size={14} aria-hidden="true" /></span>
          </button>}
          {banners.length > 1 && <div className="freshora-banner-controls" aria-label="Sản phẩm nổi bật">
            <button aria-label="Sản phẩm nổi bật trước" onClick={() => setBannerIndex(index => (index - 1 + banners.length) % banners.length)}><ArrowLeft size={17} /></button>
            <span>{bannerIndex + 1} / {banners.length}</span>
            <button aria-label="Sản phẩm nổi bật tiếp theo" onClick={() => setBannerIndex(index => (index + 1) % banners.length)}><ArrowRight size={17} /></button>
          </div>}
        </div>
        <div className="freshora-hero-art" aria-hidden="true"><img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" /></div>
      </section>
      {home.loading && <div className={`${containerClass} freshora-shell customer-loading`} role="status">Đang tìm sản phẩm tươi cho bạn…</div>}
      {home.error && <div className={`${containerClass} freshora-shell customer-notice`} role="alert">Chưa tải được danh sách cửa hàng. <button onClick={home.reload}>{CUSTOMER_COPY.tryAgain}</button></div>}
      {model && <>
        {home.categories.length > 0 && <section id="fm-categories" className={`${containerClass} freshora-shell freshora-categories`} aria-labelledby="fm-categories-title">
          <h2 id="fm-categories-title" className="sr-only">{CUSTOMER_COPY.shopByCategory}</h2>
          <div className="freshora-category-track">{home.categories.map(category => <button key={category.name} className={`freshora-category-card ${filter.category === category.name ? 'is-active' : ''}`} aria-pressed={filter.category === category.name} onClick={() => { home.setCategory(category.name); scrollTo('fm-products'); }}>
            <span className="freshora-category-image"><StoreImage src={category.imageUrl} alt="" className="size-full object-contain" fallback={<span aria-hidden="true">{category.name.slice(0, 1)}</span>} /></span>
            <strong>{category.name}</strong>
          </button>)}</div>
        </section>}
        {freshPicks.length > 0 && <section id="fm-fresh" className={`${containerClass} freshora-shell freshora-fresh`} aria-labelledby="fm-fresh-title">
          <div className="freshora-section-heading"><div><span className="freshora-hot-label">TƯƠI MỚI</span><h2 id="fm-fresh-title">Tươi mới hôm nay</h2></div><button onClick={() => scrollTo('fm-products')}>Xem tất cả <ArrowRight size={17} /></button></div>
          <div className="freshora-pick-grid">{freshPicks.map(homeCard)}</div>
        </section>}
        <section className={`${containerClass} freshora-shell freshora-promo-grid`} aria-label="Khám phá thêm thực phẩm">
          <article className="freshora-promo freshora-promo-lime">
            <div><span>TƯƠI NGON</span><h2>Tìm món ngon<br />cho hôm nay.</h2><p>Xem sản phẩm từ các cửa hàng quanh bạn.</p><button onClick={() => scrollTo('fm-products')}>Xem sản phẩm <ArrowRight size={16} /></button></div>
            <img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" loading="lazy" />
          </article>
          <article className="freshora-promo freshora-promo-red">
            <div><span>TỪ CỬA HÀNG QUANH BẠN</span><h2>Món bạn yêu thích,<br />ở cùng một nơi.</h2><p>{promoPicks[1] ? `Khám phá ${promoPicks[1].name} và nhiều sản phẩm khác.` : 'Khám phá điều mới từ mỗi cửa hàng.'}</p><button onClick={() => promoPicks[1] ? onProduct(promoPicks[1].storeSlug, promoPicks[1].productId) : scrollTo('fm-stores')}>Khám phá thêm <ArrowRight size={16} /></button></div>
            {promoPicks[1] && <StoreImage src={promoPicks[1].imageUrl} alt="" className="freshora-promo-product" />}
          </article>
        </section>
        <CustomerHighlights id="fm-highlights" sections={highlights} card={product => card(product.storeSlug, product.storeName, product)} />
        <section id="fm-products" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-products-title">
          <div className="freshora-section-heading"><div><h2 id="fm-products-title">Gợi ý cho bạn</h2><p>Sản phẩm thật và giá hiện tại từ mọi cửa hàng.</p></div><button onClick={() => { home.reset(); scrollTo('fm-products'); }}>Xem tất cả <ArrowRight size={17} /></button></div>
          <div className="freshora-category-tabs" role="group" aria-label="Lọc sản phẩm theo danh mục">
            <button aria-pressed={filter.category === null} className={filter.category === null ? 'is-active' : ''} onClick={() => home.setCategory(null)}>{CUSTOMER_COPY.allProducts}</button>
            {home.categories.map(category => <button key={category.name} aria-pressed={filter.category === category.name} className={filter.category === category.name ? 'is-active' : ''} onClick={() => home.setCategory(category.name)}>{category.name}</button>)}
          </div>
          <div className="freshora-product-toolbar"><strong>{filter.savedOnly ? CUSTOMER_COPY.savedProducts : CUSTOMER_COPY.allProducts}</strong><span>{CUSTOMER_COPY.products(filtered.length)}</span>
            <label>Cửa hàng <select aria-label="Lọc theo cửa hàng" value={filter.storeSlug ?? ''} onChange={event => home.setStore(event.target.value || null)}><option value="">{CUSTOMER_COPY.allStores}</option>{stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}</select></label>
            <button className={filter.savedOnly ? 'is-active' : ''} aria-pressed={filter.savedOnly} onClick={home.toggleSavedOnly}><Heart size={15} fill={filter.savedOnly ? 'currentColor' : 'none'} /> Đã lưu</button>
            {home.hasFilters && <button className="freshora-clear" onClick={home.reset}>Xóa bộ lọc</button>}
          </div>
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{visible.map(homeCard)}</div>
          {!filtered.length && <div className="customer-empty-state"><h3>{home.products.length === 0 ? 'Chưa có sản phẩm' : filter.savedOnly ? 'Chưa có sản phẩm đã lưu' : 'Không tìm thấy sản phẩm'}</h3><button className="customer-button" onClick={home.reset}>Xem tất cả sản phẩm</button></div>}
          {home.totalPages > 1 && <nav className="customer-home-pagination" aria-label={CUSTOMER_COPY.productPages}>
            <button disabled={home.page === 1} onClick={() => { home.setPage(home.page - 1); scrollTo('fm-products'); }} aria-label={CUSTOMER_COPY.previousPage}><ArrowLeft size={17} /> {CUSTOMER_COPY.previousPage}</button>
            <span>{CUSTOMER_COPY.pageOf(home.page, home.totalPages)}</span>
            <button disabled={home.page === home.totalPages} onClick={() => { home.setPage(home.page + 1); scrollTo('fm-products'); }} aria-label={CUSTOMER_COPY.nextPage}>{CUSTOMER_COPY.nextPage} <ArrowRight size={17} /></button>
          </nav>}
        </section>
        <section id="fm-stores" className={`${containerClass} freshora-shell freshora-stores`} aria-labelledby="fm-stores-title">
          <div className="freshora-section-heading"><div><h2 id="fm-stores-title">Mua theo cửa hàng</h2><p>Tìm món yêu thích tại những cửa hàng bạn quen.</p></div><span>{CUSTOMER_COPY.stores(stores.length)}</span></div>
          {!stores.length && <p className="customer-empty-note">Hiện chưa có cửa hàng nào mở cửa.</p>}
          <div className="freshora-store-rail">{stores.map(store => <button key={store.storeSlug} onClick={() => onStore(store.storeSlug)} className="freshora-store-card" aria-label={`Đến ${store.name}`}>
            <span className="freshora-store-cover"><StoreImage src={store.bannerUrl} alt="" className="size-full object-cover" /></span>
            <span className="freshora-store-info"><CustomerStoreLogo store={store} className="size-12 rounded-xl" /><span><strong>{store.name}</strong><small>{store.productCount === null ? 'Khám phá cửa hàng' : CUSTOMER_COPY.products(store.productCount)}</small></span><ArrowRight size={17} aria-hidden="true" /></span>
          </button>)}</div>
        </section>
        {bundles.length > 0 && <section id="fm-bundles" className="freshora-combos" aria-labelledby="fm-bundles-title"><div className={`${containerClass} freshora-shell`}>
          <div className="freshora-section-heading"><div><h2 id="fm-bundles-title">Mua cùng nhau</h2><p>Sản phẩm được chọn để dùng cùng nhau.</p></div></div>
          <div className="freshora-combo-content"><div className="freshora-combo-intro"><span>CÙNG NHAU TỐT HƠN</span><h3>Mua sắm trọn vẹn hơn.</h3><p>Tìm các combo sản phẩm từ cửa hàng bạn yêu thích.</p><img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" loading="lazy" /></div>
            <CustomerHomeBundles bundles={bundles} onBundle={onBundle} onProduct={onProduct} />
          </div>
        </div></section>}
        <section className={`${containerClass} freshora-shell freshora-benefits`} aria-label="Mua sắm cùng chúng tôi">
          <div><StoreIcon size={22} /><strong>Cửa hàng quanh bạn</strong><p>Xem sản phẩm từ các cửa hàng quanh bạn.</p></div>
          <div><Tag size={22} /><strong>Giá hiện tại</strong><p>Xem giá sản phẩm của từng cửa hàng.</p></div>
          <div><Heart size={22} /><strong>Lưu món yêu thích</strong><p>Giữ lại những sản phẩm bạn thích.</p></div>
          <div><PackageCheck size={22} /><strong>Mua cùng nhau</strong><p>Khám phá combo do cửa hàng chọn.</p></div>
        </section>
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>Khám phá thêm từ những cửa hàng bạn yêu thích.</p><button onClick={onCart}>{CUSTOMER_COPY.viewCart}</button></div></footer>
  </div>;
}
