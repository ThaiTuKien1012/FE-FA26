import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, PackageCheck, Store as StoreIcon, Tag } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource } from '../customerInteractions';
import type { Placement, StoreProduct } from '../customer.types';
import { homeCategories, matchingProductNames, type HomeProduct } from '../customerHomeModel';
import { homeHighlightSections } from '../customerHighlights';
import { useCustomerHome } from '../hooks/useCustomerHome';
import { CustomerHeader } from './CustomerHeader';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerStoreLogo } from './CustomerStoreLogo';
import { CustomerHomeBundles, homeBundlePlacements } from './CustomerHomeBundles';
import { StoreImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
import '../customer-shopping.css';
import '../customer-freshora.css';

type Props = CustomerNavigation & { onProduct: (storeSlug: string, productId: number, source?: InteractionSource) => void; onBundle: (storeSlug: string, blockNo: number, source?: InteractionSource) => void };
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });

export function CustomerHomeView({ user, onLogin, onHome, onStore, onProfile, onLogout, onProduct, onBundle, onCart }: Props) {
  const home = useCustomerHome();
  const { model, filter, saved, visible, filtered } = home;
  const [menuOpen, setMenuOpen] = useState(false);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [bannerStore, setBannerStore] = useState<string | null>(null);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);

  const stores = model?.stores ?? [];
  const categoriesByStore = stores.map(store => ({
    store,
    categories: homeCategories((model?.products ?? []).filter(product => product.storeSlug === store.storeSlug)).slice(0, 6),
  }));
  const heroStores = stores.slice(0, 2);
  const activeHeroStore = heroStores.length ? heroStores[bannerIndex % heroStores.length] : null;
  const bannerStores = stores.filter(store => model?.featured.some(product => product.storeSlug === store.storeSlug));
  const selectedBannerStore = bannerStores.some(store => store.storeSlug === bannerStore) ? bannerStore : bannerStores[0]?.storeSlug;
  const banners = (model?.featured ?? []).filter(product => product.storeSlug === selectedBannerStore);
  const bundles = model?.storefronts.filter(item => homeBundlePlacements(item.home).length > 0) ?? [];
  const card = (slug: string, storeName: string, product: StoreProduct, placement?: Placement) => <ProductCard key={`${slug}/${product.productId}`}
    product={product} storeLabel={storeName} saved={saved.includes(`${slug}/${product.productId}`)} quantity={0}
    onSave={() => home.toggleSaved(`${slug}/${product.productId}`)} onOpen={() => {
      const source = placementInteractionSource(slug, placement, product.productId);
      recordCustomerInteraction(user, 'CLICK', source);
      onProduct(slug, product.productId, source);
    }} />;
  const homeCard = (product: HomeProduct) => card(product.storeSlug, product.storeName, product);
  const highlights = homeHighlightSections(model?.storefronts ?? []);
  const searchMatches = matchingProductNames(model?.products ?? [], filter.query).map(product => ({
    key: `${product.storeSlug}/${product.productId}`, label: product.name, detail: product.storeName, imageUrl: product.imageUrl,
  }));

  return <div className="customer-shopping customer-home freshora-home" lang="en">
    <a className="customer-skip" href="#fm-main">Skip to main content</a>
    <CustomerHeader query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} savedCount={saved.length}
      savedOnly={filter.savedOnly} toggleSavedOnly={() => { home.toggleSavedOnly(); scrollTo('fm-products'); }} cartCount={null}
      openCart={onCart} onLogin={onLogin} onHome={onHome} showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} searchSuggestions={searchMatches}
      onSuggestionSelect={suggestion => { const [slug, id] = suggestion.key.split('/'); onProduct(slug, Number(id)); }} />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
      <div className={`freshora-nav-links ${menuOpen ? 'is-open' : ''}`}>
        {[['Shop', 'fm-products']].map(([label, id]) =>
          <a key={id} href={`#${id}`} onClick={() => { setMenuOpen(false); setStoreMenuOpen(false); setCategoryMenuOpen(false); }}>{label}</a>)}
        <div className="freshora-store-menu-wrap freshora-category-menu-wrap">
          <button type="button" className={categoryMenuOpen ? 'is-active' : ''} aria-expanded={categoryMenuOpen} aria-controls="freshora-category-menu" onClick={() => { setCategoryMenuOpen(open => !open); setStoreMenuOpen(false); }}>Categories</button>
          {categoryMenuOpen && <div id="freshora-category-menu" className="freshora-store-menu freshora-category-menu" aria-label="Choose a category">
            <strong>Categories by store</strong>
            <div>{categoriesByStore.map(({ store, categories }) => <section key={store.storeSlug} className="freshora-category-menu-store">
              <div><CustomerStoreLogo store={store} className="size-8 rounded-lg" /><b>{store.name}</b></div>
              {categories.length > 0 ? <div>{categories.map(category => <button key={category.name} type="button" onClick={() => { home.setStore(store.storeSlug); home.setCategory(category.name); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>
                <strong>{category.name}</strong>
              </button>)}</div> : <small>No categories available yet.</small>}
            </section>)}</div>
          </div>}
        </div>
        <div className="freshora-store-menu-wrap">
          <button type="button" className={storeMenuOpen ? 'is-active' : ''} aria-expanded={storeMenuOpen} aria-controls="freshora-store-menu" onClick={() => { setStoreMenuOpen(open => !open); setCategoryMenuOpen(false); }}>Stores</button>
          {storeMenuOpen && <div id="freshora-store-menu" className="freshora-store-menu" role="menu" aria-label="Choose a store">
            <strong>Choose a store</strong>
            <div>{stores.map(store => <button key={store.storeSlug} type="button" role="menuitem" onClick={() => { setStoreMenuOpen(false); setMenuOpen(false); onStore(store.storeSlug); }}>
              <CustomerStoreLogo store={store} className="size-11 rounded-xl" />
              <span><b>{store.name}</b><small>{store.productCount === null ? 'Explore store' : `${store.productCount} products`}</small></span>
            </button>)}</div>
            {!stores.length && <p>No stores are open right now.</p>}
          </div>}
        </div>
        {bundles.length > 0 && <a href="#fm-bundles" onClick={() => { setMenuOpen(false); setStoreMenuOpen(false); setCategoryMenuOpen(false); }}>Recommended Bundles</a>}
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
        {banners.length > 0 && <section id="fm-banner" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-banner-title">
          <div className="freshora-section-heading"><div><h2 id="fm-banner-title">Featured Products</h2></div>
            {bannerStores.length > 1 && <label className="text-sm font-medium">Store <select aria-label="Featured products store" className="ml-2 rounded-lg border border-[#dce6df] bg-white px-3 py-2" value={selectedBannerStore ?? ''} onChange={event => { setBannerStore(event.target.value); setBannerIndex(0); }}>{bannerStores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}</select></label>}
          </div>
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{banners.map(product => card(product.storeSlug, product.storeName, product, product.placement))}</div>
        </section>}
        {bundles.length > 0 && <section id="fm-bundles" className="freshora-combos" aria-labelledby="fm-bundles-title"><div className={`${containerClass} freshora-shell`}>
          <div className="freshora-section-heading"><h2 id="fm-bundles-title">Recommended Bundles</h2></div>
          <CustomerHomeBundles bundles={bundles} user={user} onLogin={onLogin} onReload={home.reload} loading={home.loading}
            onBundle={onBundle} onProduct={onProduct} />
        </div></section>}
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
        <CustomerHighlights id="fm-highlights" sections={highlights} card={product => card(product.storeSlug, product.storeName, product)} />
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
