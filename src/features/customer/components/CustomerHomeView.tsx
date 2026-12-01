import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, PackageCheck, Store as StoreIcon, Tag } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import type { StoreProduct } from '../customer.types';
import { homeCategories, promoProducts, type HomeProduct } from '../customerHomeModel';
import { homeHighlightSections } from '../customerHighlights';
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
  const [bannerStore, setBannerStore] = useState<string | null>(null);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);

  const stores = model?.stores ?? [];
  const heroStores = stores.slice(0, 2);
  const activeHeroStore = heroStores.length ? heroStores[bannerIndex % heroStores.length] : null;
  const heroCategories = activeHeroStore ? homeCategories((model?.products ?? []).filter(product => product.storeSlug === activeHeroStore.storeSlug)) : [];
  const bannerStores = stores.filter(store => model?.featured.some(product => product.storeSlug === store.storeSlug));
  const selectedBannerStore = bannerStores.some(store => store.storeSlug === bannerStore) ? bannerStore : bannerStores[0]?.storeSlug;
  const banners = (model?.featured ?? []).filter(product => product.storeSlug === selectedBannerStore);
  const bundles = model?.storefronts.filter(item => item.home?.fallbackType === null && item.home.zones.some(zone => zone.name === 'BUNDLE' && zone.placements.some(placement => placement.products.length >= 2))) ?? [];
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
        {[['Shop', 'fm-products'], ['Categories', 'fm-categories'], ['Stores', 'fm-stores'], ...(bundles.length ? [['Shop together', 'fm-bundles']] : [])].map(([label, id]) =>
          <a key={id} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>)}
      </div>
      <span className="freshora-nav-note">Fresh finds from stores you love</span>
    </nav></div>
    <main id="fm-main">
      <section className={`${containerClass} freshora-shell freshora-hero freshora-hero-store`} aria-labelledby="home-title">
        <div className="freshora-hero-copy">
          <span className="freshora-hero-eyebrow">EXPLORE OUR STORES</span>
          <h1 id="home-title" aria-live="polite">{activeHeroStore?.name ?? 'Fresh groceries'}</h1>
          <p>Browse the products and categories from this store.</p>
          <div className="freshora-hero-actions">
            <button className="freshora-primary-button" onClick={() => activeHeroStore && onStore(activeHeroStore.storeSlug)}>Visit store <ArrowRight size={18} aria-hidden="true" /></button>
            <button className="freshora-hero-secondary" onClick={() => scrollTo('fm-categories')}>Browse categories <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
          {heroStores.length > 1 && <div className="freshora-banner-controls" aria-label="Store banners">
            <button aria-label="Previous store banner" onClick={() => setBannerIndex(index => (index - 1 + heroStores.length) % heroStores.length)}><ArrowLeft size={17} /></button>
            <span>{bannerIndex + 1} / {heroStores.length}</span>
            <button aria-label="Next store banner" onClick={() => setBannerIndex(index => (index + 1) % heroStores.length)}><ArrowRight size={17} /></button>
          </div>}
        </div>
        <div className="freshora-hero-art" aria-hidden="true"><StoreImage src={activeHeroStore?.bannerUrl ?? null} alt="" className="freshora-hero-store-image" fallback={<img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" />} /></div>
      </section>
      {home.loading && <div className={`${containerClass} freshora-shell customer-loading`} role="status">Finding fresh picks for you…</div>}
      {home.error && <div className={`${containerClass} freshora-shell customer-notice`} role="alert">We could not load the stores right now. <button onClick={home.reload}>Try again</button></div>}
      {model && <>
        {heroCategories.length > 0 && <section id="fm-categories" className={`${containerClass} freshora-shell freshora-categories`} aria-labelledby="fm-categories-title">
          <h2 id="fm-categories-title">Categories at {activeHeroStore?.name}</h2>
          <div className="freshora-category-track" key={activeHeroStore?.storeSlug}>{heroCategories.map(category => <button key={category.name} className={`freshora-category-card ${filter.category === category.name && filter.storeSlug === activeHeroStore?.storeSlug ? 'is-active' : ''}`} aria-pressed={filter.category === category.name && filter.storeSlug === activeHeroStore?.storeSlug} onClick={() => { home.setStore(activeHeroStore?.storeSlug ?? null); home.setCategory(category.name); scrollTo('fm-products'); }}>
            <span className="freshora-category-image"><StoreImage src={category.imageUrl} alt="" className="size-full object-contain" fallback={<span aria-hidden="true">{category.name.slice(0, 1)}</span>} /></span>
            <strong>{category.name}</strong>
          </button>)}</div>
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
        {banners.length > 0 && <section id="fm-banner" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-banner-title">
          <div className="freshora-section-heading"><div><h2 id="fm-banner-title">Featured products</h2></div>
            {bannerStores.length > 1 && <label className="text-sm font-medium">Store <select aria-label="Featured products store" className="ml-2 rounded-lg border border-[#dce6df] bg-white px-3 py-2" value={selectedBannerStore ?? ''} onChange={event => { setBannerStore(event.target.value); setBannerIndex(0); }}>{bannerStores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}</select></label>}
          </div>
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{banners.map(homeCard)}</div>
        </section>}
        <section id="fm-products" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-products-title">
          <div className="freshora-section-heading"><div><h2 id="fm-products-title">All products</h2><p>Explore real products and current prices from every store.</p></div><button onClick={() => { home.reset(); scrollTo('fm-products'); }}>View all <ArrowRight size={17} /></button></div>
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
