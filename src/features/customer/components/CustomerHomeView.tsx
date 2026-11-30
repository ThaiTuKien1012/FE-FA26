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
    onSave={() => home.toggleSaved(`${slug}/${product.productId}`)} onOpen={() => onProduct(slug, product.productId)} english />;
  const homeCard = (product: HomeProduct) => card(product.storeSlug, product.storeName, product);
  const highlights = homeHighlightSections(model?.storefronts ?? []);

  return <div className="customer-shopping customer-home freshora-home" lang="en">
    <a className="customer-skip" href="#fm-main">Skip to main content</a>
    <CustomerHeader query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} savedCount={saved.length}
      savedOnly={filter.savedOnly} toggleSavedOnly={() => { home.toggleSavedOnly(); scrollTo('fm-products'); }} cartCount={null}
      openCart={onCart} onLogin={onLogin} onHome={onHome} showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} english />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
      <div className={`freshora-nav-links ${menuOpen ? 'is-open' : ''}`}>
        {[['Shop', 'fm-products'], ['Categories', 'fm-categories'], ['Fresh picks', 'fm-fresh'], ['Stores', 'fm-stores'], ...(bundles.length ? [['Shop together', 'fm-bundles']] : [])].map(([label, id]) =>
          <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>)}
      </div>
      <span className="freshora-nav-note">Fresh finds from stores you love</span>
    </nav></div>
    <main id="fm-main">
      <section className={`${containerClass} freshora-shell freshora-hero`} aria-labelledby="home-title">
        <div className="freshora-hero-copy">
          <span className="freshora-hero-eyebrow">FRESH FINDS, EVERY DAY</span>
          <h1 id="home-title">Fresh groceries<br />for <em>your everyday.</em></h1>
          <p>Explore products from local stores, find a new favorite, and make every day a little fresher.</p>
          <div className="freshora-hero-actions">
            <button className="freshora-primary-button" onClick={() => scrollTo('fm-products')}>Shop now <ArrowRight size={18} aria-hidden="true" /></button>
            <button className="freshora-hero-secondary" onClick={() => scrollTo('fm-stores')}>Explore stores <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
          {activeBanner && <button className="freshora-featured-product" onClick={() => onProduct(activeBanner.storeSlug, activeBanner.productId)}>
            <span>FEATURED BY {activeBanner.storeName}</span>
            <strong>{activeBanner.name}</strong>
            <span>{formatCustomerMoney(activeBanner.sellingPrice)} <ArrowRight size={14} aria-hidden="true" /></span>
          </button>}
          {banners.length > 1 && <div className="freshora-banner-controls" aria-label="Featured products">
            <button aria-label="Previous featured product" onClick={() => setBannerIndex(index => (index - 1 + banners.length) % banners.length)}><ArrowLeft size={17} /></button>
            <span>{bannerIndex + 1} / {banners.length}</span>
            <button aria-label="Next featured product" onClick={() => setBannerIndex(index => (index + 1) % banners.length)}><ArrowRight size={17} /></button>
          </div>}
        </div>
        <div className="freshora-hero-art" aria-hidden="true"><img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" /></div>
      </section>
      {home.loading && <div className={`${containerClass} freshora-shell customer-loading`} role="status">Finding fresh picks for you…</div>}
      {home.error && <div className={`${containerClass} freshora-shell customer-notice`} role="alert">We could not load the stores right now. <button onClick={home.reload}>Try again</button></div>}
      {model && <>
        {home.categories.length > 0 && <section id="fm-categories" className={`${containerClass} freshora-shell freshora-categories`} aria-labelledby="fm-categories-title">
          <h2 id="fm-categories-title" className="sr-only">Shop by category</h2>
          <div className="freshora-category-track">{home.categories.map(category => <button key={category.name} className={`freshora-category-card ${filter.category === category.name ? 'is-active' : ''}`} aria-pressed={filter.category === category.name} onClick={() => { home.setCategory(category.name); scrollTo('fm-products'); }}>
            <span className="freshora-category-image"><StoreImage src={category.imageUrl} alt="" className="size-full object-contain" fallback={<span aria-hidden="true">{category.name.slice(0, 1)}</span>} /></span>
            <strong>{category.name}</strong>
          </button>)}</div>
        </section>}
        {freshPicks.length > 0 && <section id="fm-fresh" className={`${containerClass} freshora-shell freshora-fresh`} aria-labelledby="fm-fresh-title">
          <div className="freshora-section-heading"><div><span className="freshora-hot-label">FRESH PICKS</span><h2 id="fm-fresh-title">Today's Fresh Picks</h2></div><button onClick={() => scrollTo('fm-products')}>View all <ArrowRight size={17} /></button></div>
          <div className="freshora-pick-grid">{freshPicks.map(homeCard)}</div>
        </section>}
        <section className={`${containerClass} freshora-shell freshora-promo-grid`} aria-label="Explore more groceries">
          <article className="freshora-promo freshora-promo-lime">
            <div><span>FRESH FINDS</span><h2>Find something<br />good today.</h2><p>Browse products from the stores around you.</p><button onClick={() => scrollTo('fm-products')}>Shop products <ArrowRight size={16} /></button></div>
            <img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" loading="lazy" />
          </article>
          <article className="freshora-promo freshora-promo-red">
            <div><span>FROM LOCAL STORES</span><h2>Your favorites,<br />all in one place.</h2><p>{promoPicks[1] ? `Discover ${promoPicks[1].name} and more.` : 'Discover something new from every store.'}</p><button onClick={() => promoPicks[1] ? onProduct(promoPicks[1].storeSlug, promoPicks[1].productId) : scrollTo('fm-stores')}>Explore more <ArrowRight size={16} /></button></div>
            {promoPicks[1] && <StoreImage src={promoPicks[1].imageUrl} alt="" className="freshora-promo-product" />}
          </article>
        </section>
        <CustomerHighlights id="fm-highlights" english sections={highlights} card={product => card(product.storeSlug, product.storeName, product)} />
        <section id="fm-products" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-products-title">
          <div className="freshora-section-heading"><div><h2 id="fm-products-title">Best picks for you</h2><p>Explore real products and current prices from every store.</p></div><button onClick={() => { home.reset(); scrollTo('fm-products'); }}>View all <ArrowRight size={17} /></button></div>
          <div className="freshora-category-tabs" role="group" aria-label="Filter products by category">
            <button aria-pressed={filter.category === null} className={filter.category === null ? 'is-active' : ''} onClick={() => home.setCategory(null)}>All products</button>
            {home.categories.map(category => <button key={category.name} aria-pressed={filter.category === category.name} className={filter.category === category.name ? 'is-active' : ''} onClick={() => home.setCategory(category.name)}>{category.name}</button>)}
          </div>
          <div className="freshora-product-toolbar"><strong>{filter.savedOnly ? 'Saved products' : 'Shop all products'}</strong><span>{filtered.length} {filtered.length === 1 ? 'product' : 'products'}</span>
            <label>Store <select aria-label="Filter by store" value={filter.storeSlug ?? ''} onChange={event => home.setStore(event.target.value || null)}><option value="">All stores</option>{stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}</select></label>
            <button className={filter.savedOnly ? 'is-active' : ''} aria-pressed={filter.savedOnly} onClick={home.toggleSavedOnly}><Heart size={15} fill={filter.savedOnly ? 'currentColor' : 'none'} /> Saved</button>
            {home.hasFilters && <button className="freshora-clear" onClick={home.reset}>Clear filters</button>}
          </div>
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{visible.map(homeCard)}</div>
          {!filtered.length && <div className="customer-empty-state"><h3>{home.products.length === 0 ? 'No products yet' : filter.savedOnly ? 'No saved products yet' : 'No products found'}</h3><button className="customer-button" onClick={home.reset}>Browse all products</button></div>}
          {home.totalPages > 1 && <nav className="customer-home-pagination" aria-label="Product pages">
            <button disabled={home.page === 1} onClick={() => { home.setPage(home.page - 1); scrollTo('fm-products'); }} aria-label="Previous page"><ArrowLeft size={17} /> Previous</button>
            <span>Page {home.page} of {home.totalPages}</span>
            <button disabled={home.page === home.totalPages} onClick={() => { home.setPage(home.page + 1); scrollTo('fm-products'); }} aria-label="Next page">Next <ArrowRight size={17} /></button>
          </nav>}
        </section>
        <section id="fm-stores" className={`${containerClass} freshora-shell freshora-stores`} aria-labelledby="fm-stores-title">
          <div className="freshora-section-heading"><div><h2 id="fm-stores-title">Shop by store</h2><p>Find your favorites at the stores you know.</p></div><span>{stores.length} {stores.length === 1 ? 'store' : 'stores'}</span></div>
          {!stores.length && <p className="customer-empty-note">No stores are open right now.</p>}
          <div className="freshora-store-rail">{stores.map(store => <button key={store.storeSlug} onClick={() => onStore(store.storeSlug)} className="freshora-store-card" aria-label={`Visit ${store.name}`}>
            <span className="freshora-store-cover"><StoreImage src={store.bannerUrl} alt="" className="size-full object-cover" /></span>
            <span className="freshora-store-info"><CustomerStoreLogo store={store} className="size-12 rounded-xl" /><span><strong>{store.name}</strong><small>{store.productCount === null ? 'Explore store' : `${store.productCount} products`}</small></span><ArrowRight size={17} aria-hidden="true" /></span>
          </button>)}</div>
        </section>
        {bundles.length > 0 && <section id="fm-bundles" className="freshora-combos" aria-labelledby="fm-bundles-title"><div className={`${containerClass} freshora-shell`}>
          <div className="freshora-section-heading"><div><h2 id="fm-bundles-title">Shop together</h2><p>Products selected to go well together.</p></div></div>
          <div className="freshora-combo-content"><div className="freshora-combo-intro"><span>BETTER TOGETHER</span><h3>Make more of every shop.</h3><p>Find product combinations from your favorite stores.</p><img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" loading="lazy" /></div>
            <CustomerHomeBundles bundles={bundles} onBundle={onBundle} onProduct={onProduct} />
          </div>
        </div></section>}
        <section className={`${containerClass} freshora-shell freshora-benefits`} aria-label="Shopping with us">
          <div><StoreIcon size={22} /><strong>Local stores</strong><p>Browse products from the stores around you.</p></div>
          <div><Tag size={22} /><strong>Current prices</strong><p>See product prices from each store.</p></div>
          <div><Heart size={22} /><strong>Save favorites</strong><p>Keep the products you love close by.</p></div>
          <div><PackageCheck size={22} /><strong>Shop together</strong><p>Discover combinations picked by stores.</p></div>
        </section>
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>Discover more from the stores you love.</p><button onClick={onCart}>View cart</button></div></footer>
  </div>;
}
