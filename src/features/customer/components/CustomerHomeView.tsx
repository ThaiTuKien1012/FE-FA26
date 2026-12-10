import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Heart, PackageCheck, Store as StoreIcon, Tag } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource } from '../customerInteractions';
import type { Placement } from '../customer.types';
import { homeCategories, matchingProductNames, type HomeProduct } from '../customerHomeModel';
import { placementProducts } from '../customerPlacements';
import { homeHighlightSections } from '../customerHighlights';
import { useCustomerHome } from '../hooks/useCustomerHome';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { CustomerHeader } from './CustomerHeader';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerStoreLogo } from './CustomerStoreLogo';
import { homeBundlePlacements } from './CustomerHomeBundles';
import { CustomerHomeBundleCards } from './CustomerHomeBundleCards';
import { CustomerAddNotice } from './CustomerAddNotice';
import { CustomerCartDialog } from './CustomerCartDialog';
import { ProductImage, StoreImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
import '../customer-shopping.css';
import '../customer-freshora.css';

type Props = CustomerNavigation & { initialStoreSlug?: string | null; onSelectStore: (storeSlug: string) => void; onProduct: (storeSlug: string, productId: number, source?: InteractionSource) => void; onBundle: (storeSlug: string, blockNo: number, source?: InteractionSource) => void; onCartForStore: (storeSlug: string | null) => void };
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });

export function CustomerHomeView({ user, onLogin, onHome, onProfile, onLogout, onProduct, onBundle, onCart, onCartForStore, initialStoreSlug, onSelectStore }: Props) {
  const home = useCustomerHome(initialStoreSlug);
  const { model, filter, saved, visible, filtered } = home;
  const [menuOpen, setMenuOpen] = useState(false);
  const [storeMenuOpen, setStoreMenuOpen] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [addedProduct, setAddedProduct] = useState<{ product: HomeProduct; sequence: number } | null>(null);
  const cartDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);
  useEffect(() => {
    if (!addedProduct) return;
    const timeout = window.setTimeout(() => setAddedProduct(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [addedProduct]);

  const stores = model?.stores ?? [];
  const selectedStoreSlug = home.selectedStoreSlug;
  const selectStore = (slug: string) => { home.setStore(slug); onSelectStore(slug); };
  const cart = useCustomerCart(selectedStoreSlug ?? '', user);
  const selectedStore = stores.find(store => store.storeSlug === selectedStoreSlug);
  const openQuickCart = () => {
    if (!selectedStoreSlug) { onCart?.(); return; }
    if (user?.role !== 'End-Customer') { onCartForStore(selectedStoreSlug); return; }
    void cart.load();
    if (!cartDialog.current?.open) cartDialog.current?.showModal();
  };
  const addProduct = (product: HomeProduct, source?: InteractionSource) => {
    recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
    if (!user) { onLogin(); return; }
    void cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 }).then(error => {
      if (!error) setAddedProduct(previous => ({ product, sequence: (previous?.sequence ?? 0) + 1 }));
    });
  };
  const activeHeroStore = selectedStore;
  const selectedHome = model?.storefronts.find(item => item.store.storeSlug === selectedStoreSlug);
  const prioritySections = ([
    { type: 'EXPIRY', title: 'Enjoy soon' },
    { type: 'SEASONAL', title: 'In season' },
  ] as const).map(({ type, title }) => ({
    type,
    title,
    products: placementProducts(selectedHome?.home, type).map(({ product }) => ({
      ...product,
      storeSlug: selectedHome?.store.storeSlug ?? '',
      storeName: selectedHome?.store.name ?? '',
    })),
  })).filter(section => section.products.length > 0);
  const banners = (model?.featured ?? []).filter(product => product.storeSlug === selectedStoreSlug);
  const bundles = model?.storefronts.filter(item => item.store.storeSlug === selectedStoreSlug && homeBundlePlacements(item.home).length > 0) ?? [];
  const homeCard = (product: HomeProduct) => <div className="freshora-catalog-product" key={`${product.storeSlug}/${product.productId}`}>
    <ProductCard product={product} saved={saved.includes(`${product.storeSlug}/${product.productId}`)}
      quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
      onSave={() => home.toggleSaved(`${product.storeSlug}/${product.productId}`)}
      onOpen={() => onProduct(product.storeSlug, product.productId)}
      onAdd={() => addProduct(product)}
      blocked={cart.blocked} iconOnlyAdd showQuantityBadge={false} english />
  </div>;
  const hotCard = (product: HomeProduct & { placement?: Placement }) => <div className="freshora-hot-product" key={`${product.storeSlug}/${product.productId}`}>
    <span className="freshora-hot-badge">Featured</span>
    <ProductCard product={product} saved={saved.includes(`${product.storeSlug}/${product.productId}`)}
      quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
      onSave={() => home.toggleSaved(`${product.storeSlug}/${product.productId}`)}
      onOpen={() => {
        const source = placementInteractionSource(product.storeSlug, product.placement, product.productId);
        recordCustomerInteraction(user, 'CLICK', source);
        onProduct(product.storeSlug, product.productId, source);
      }}
      onAdd={() => addProduct(product, placementInteractionSource(product.storeSlug, product.placement, product.productId))}
      blocked={cart.blocked} iconOnlyAdd showQuantityBadge={false} english />
  </div>;
  const highlights = homeHighlightSections(model?.storefronts.filter(item => item.store.storeSlug === selectedStoreSlug) ?? []);
  const searchMatches = matchingProductNames((model?.products ?? []).filter(product => product.storeSlug === selectedStoreSlug), filter.query).map(product => ({
    key: `${product.storeSlug}/${product.productId}`, label: product.name, detail: product.storeName, imageUrl: product.imageUrl,
  }));

  return <div className="customer-shopping customer-home freshora-home" lang="en">
    {addedProduct && <CustomerAddNotice name={addedProduct.product.name} imageUrl={addedProduct.product.imageUrl} storeName={addedProduct.product.storeName} quantity={1} onDismiss={() => setAddedProduct(null)} onCart={() => onCartForStore(addedProduct.product.storeSlug)} />}
    <a className="customer-skip" href="#fm-main">Skip to main content</a>
    <CustomerHeader brandVariant="homepage" query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} savedCount={saved.length}
      savedOnly={filter.savedOnly} toggleSavedOnly={() => { home.toggleSavedOnly(); scrollTo('fm-products'); }} cartCount={selectedStoreSlug ? cart.count : null}
      openCart={openQuickCart} onLogin={onLogin} onHome={onHome} showSignInLabel user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} searchSuggestions={searchMatches}
      onSuggestionSelect={suggestion => { const [slug, id] = suggestion.key.split('/'); onProduct(slug, Number(id)); }} english />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
      <div className={`freshora-nav-links ${menuOpen ? 'is-open' : ''}`}>
        {[['Shop', 'fm-products']].map(([label, id]) =>
          <a key={id} href={`#${id}`} onClick={() => { setMenuOpen(false); setStoreMenuOpen(false); setCategoryMenuOpen(false); }}>{label}</a>)}
        <a className="freshora-hot-sale-link" href="#fm-products" onClick={() => { setMenuOpen(false); setStoreMenuOpen(false); setCategoryMenuOpen(false); }}>Hot Deals</a>
        <div className="freshora-store-menu-wrap freshora-category-menu-wrap">
          <button type="button" className={categoryMenuOpen ? 'is-active' : ''} aria-expanded={categoryMenuOpen} aria-controls="freshora-category-menu" onClick={() => { setCategoryMenuOpen(open => !open); setStoreMenuOpen(false); }}>Categories</button>
          {categoryMenuOpen && <div id="freshora-category-menu" className="freshora-store-menu freshora-category-menu" aria-label="Choose a category">
            <strong>Categories at {selectedStore?.name ?? 'this store'}</strong>
            <div className="freshora-current-categories">
              <button type="button" onClick={() => { home.setCategory(null); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>All products</button>
              {home.categories.map(category => <button key={category.name} type="button" onClick={() => { home.setCategory(category.name); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>{category.name}</button>)}
              {home.categories.length === 0 && <small>No categories available yet.</small>}
            </div>
          </div>}
        </div>
        <div className="freshora-store-menu-wrap">
          <button type="button" className={storeMenuOpen ? 'is-active' : ''} aria-expanded={storeMenuOpen} aria-controls="freshora-store-menu" onClick={() => { setStoreMenuOpen(open => !open); setCategoryMenuOpen(false); }}>Stores</button>
          {storeMenuOpen && <div id="freshora-store-menu" className="freshora-store-menu" role="menu" aria-label="Choose a store">
            <strong>Choose a store</strong>
            <div>{stores.map(store => <button key={store.storeSlug} type="button" role="menuitem" onClick={() => { setStoreMenuOpen(false); setMenuOpen(false); selectStore(store.storeSlug); }}>
              <CustomerStoreLogo store={store} className="size-11 rounded-xl" />
              <span><b>{store.name}</b><small>{store.productCount === null ? 'Explore store' : `${store.productCount} products`}</small></span>
            </button>)}</div>
            {!stores.length && <p>No stores are open right now.</p>}
          </div>}
        </div>
        {bundles.length > 0 && <a href="#fm-bundles" onClick={() => { setMenuOpen(false); setStoreMenuOpen(false); setCategoryMenuOpen(false); }}>Combos</a>}
      </div>
    </nav></div>
    <main id="fm-main">
      <section className={`${containerClass} freshora-shell freshora-hero freshora-hero-store`} aria-labelledby="home-title">
        <div className="freshora-hero-copy">
          <span className="freshora-hero-eyebrow">EXPLORE OUR STORES</span>
          <h1 id="home-title" aria-live="polite">{activeHeroStore?.name ?? 'Fresh groceries'}</h1>
          <p>Browse the products and categories from this store.</p>
          <div className="freshora-hero-actions">
            <button className="freshora-primary-button" onClick={() => scrollTo('fm-products')}>Shop products <ArrowRight size={18} aria-hidden="true" /></button>
            <button className="freshora-hero-secondary" onClick={() => { setCategoryMenuOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Browse categories <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
          {stores.length > 1 && <div className="freshora-banner-controls" aria-label="Choose store">
            <button aria-label="Previous store" onClick={() => selectStore(stores[(stores.findIndex(store => store.storeSlug === selectedStoreSlug) - 1 + stores.length) % stores.length].storeSlug)}><ArrowLeft size={17} /></button>
            <span>{stores.findIndex(store => store.storeSlug === selectedStoreSlug) + 1} / {stores.length}</span>
            <button aria-label="Next store" onClick={() => selectStore(stores[(stores.findIndex(store => store.storeSlug === selectedStoreSlug) + 1) % stores.length].storeSlug)}><ArrowRight size={17} /></button>
          </div>}
        </div>
        <div className="freshora-hero-art" aria-hidden="true"><StoreImage src={activeHeroStore?.bannerUrl ?? null} alt="" className="freshora-hero-store-image" fallback={<img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" />} /></div>
      </section>
      {home.loading && <div className={`${containerClass} freshora-shell customer-loading`} role="status">Finding fresh picks for you…</div>}
      {home.error && <div className={`${containerClass} freshora-shell customer-notice`} role="alert">We could not load the stores right now. <button onClick={home.reload}>Try again</button></div>}
      {model && <>
        {prioritySections.map(section => <section key={section.type} className={`${containerClass} freshora-shell freshora-products`} aria-label={section.title} data-module={section.type}>
          <div className="freshora-section-heading"><h2>{section.title}</h2></div>
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{section.products.map(homeCard)}</div>
        </section>)}
        {banners.length > 0 && <section id="fm-banner" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-banner-title" data-module="BANNER">
          <div className="freshora-section-heading"><div><h2 id="fm-banner-title">Featured products</h2></div>
          </div>
          {cart.message && cart.message !== 'Cart updated.' && <p className="freshora-cart-message" role="alert">{cart.message}</p>}
          <div className="fm-products-grid customer-product-grid freshora-products-grid freshora-hot-grid">{banners.map(hotCard)}</div>
        </section>}
        {bundles.length > 0 && <section id="fm-bundles" className="freshora-combos" aria-labelledby="fm-bundles-title" data-module="BUNDLE"><div className={`${containerClass} freshora-shell`}>
          <div className="freshora-section-heading"><div><h2 id="fm-bundles-title">Combos</h2><p>Good products, picked together by this store.</p></div></div>
          <div className="freshora-combo-content"><div className="freshora-combo-intro"><div className="freshora-combo-intro-copy"><span>BETTER TOGETHER</span><h3>Good things go together.</h3><p>Explore ready-made combos from this store.</p></div><img src="/images/customer-home/fresh/freshora-grocery-bag.webp" alt="" loading="lazy" /></div>
            <CustomerHomeBundleCards bundles={bundles} user={user} onBundle={onBundle} onProduct={onProduct} />
          </div>
        </div></section>}
        <section id="fm-products" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-products-title">
          <div className="freshora-section-heading"><div><h2 id="fm-products-title">Products at {selectedStore?.name ?? 'this store'}</h2><p>Explore products and current prices from this store.</p></div><button onClick={() => { home.reset(); scrollTo('fm-products'); }}>View all <ArrowRight size={17} /></button></div>
          <div className="freshora-product-toolbar"><strong>{filter.savedOnly ? 'Saved products' : 'Shop all products'}</strong><span>{filtered.length} {filtered.length === 1 ? 'product' : 'products'}</span>
            <label>Store <select aria-label="Choose store" value={selectedStoreSlug ?? ''} onChange={event => selectStore(event.target.value)}>{stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}</select></label>
            <label>Category <select aria-label="Filter by category" value={filter.category ?? ''} onChange={event => home.setCategory(event.target.value || null)}><option value="">All categories</option>{home.categories.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}</select></label>
            <button type="button" className={`freshora-saved-filter${filter.savedOnly ? ' is-active' : ''}`} aria-pressed={filter.savedOnly} onClick={home.toggleSavedOnly}><Heart size={18} fill={filter.savedOnly ? 'currentColor' : 'none'} aria-hidden="true" /> Saved only</button>
            {home.hasFilters && <button className="freshora-clear" onClick={home.reset}>Clear filters</button>}
          </div>
          <div className="freshora-product-toolbar freshora-product-filters" aria-label="Product filters">
            <label>Price <select aria-label="Filter by price" value={filter.priceRange ?? 'all'} onChange={event => home.setPriceRange(event.target.value as NonNullable<typeof filter.priceRange>)}>
              <option value="all">Any price</option><option value="under50">Under 50,000 ₫</option><option value="50to100">50,000 – 100,000 ₫</option><option value="100to200">100,000 – 200,000 ₫</option><option value="over200">200,000 ₫ and above</option>
            </select></label>
            <label className="freshora-stock-filter"><input type="checkbox" checked={filter.inStockOnly ?? false} onChange={home.toggleInStockOnly} /> In stock only</label>
            <label className="freshora-product-sort">Sort by <select aria-label="Sort products" value={filter.sort ?? 'default'} onChange={event => home.setSort(event.target.value as NonNullable<typeof filter.sort>)}><option value="default">Recommended</option><option value="priceAsc">Price: low to high</option><option value="priceDesc">Price: high to low</option><option value="name">Name: A–Z</option></select></label>
          </div>
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{visible.map(homeCard)}</div>
          {!filtered.length && <div className="customer-empty-state"><h3>{home.products.length === 0 ? 'No products yet' : filter.savedOnly ? 'No saved products yet' : 'No products found'}</h3><button className="customer-button" onClick={home.reset}>Browse all products</button></div>}
          {home.totalPages > 1 && <nav className="customer-home-pagination" aria-label="Product pages">
            <button disabled={home.page === 1} onClick={() => home.setPage(home.page - 1)} aria-label="Previous page"><ArrowLeft size={17} /> Previous</button>
            <span aria-live="polite">Page {home.page} of {home.totalPages}</span>
            <button disabled={home.page === home.totalPages} onClick={() => home.setPage(home.page + 1)} aria-label="Next page">Next <ArrowRight size={17} /></button>
          </nav>}
        </section>
        <CustomerHighlights id="fm-highlights" sections={highlights} card={homeCard} homepage />
        <section className={`${containerClass} freshora-shell freshora-benefits`} aria-label="Shopping with us">
          <div><StoreIcon size={22} /><strong>Local stores</strong><p>Browse products from the stores around you.</p></div>
          <div><Tag size={22} /><strong>Current prices</strong><p>See product prices from each store.</p></div>
          <div><Heart size={22} /><strong>Save favorites</strong><p>Keep the products you love close by.</p></div>
          <div><PackageCheck size={22} /><strong>Shop together</strong><p>Discover combinations picked by stores.</p></div>
        </section>
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>Discover more from the stores you love.</p><button onClick={() => selectedStoreSlug ? onCartForStore(selectedStoreSlug) : onCart?.()}>View cart</button></div></footer>
    <CustomerCartDialog user={user} dialogRef={cartDialog} storeName={selectedStore?.name ?? cart.cart?.store.name ?? 'Your store'} state={cart} onLogin={onLogin} onFullCart={() => { if (selectedStoreSlug) onCartForStore(selectedStoreSlug); }} onNavigateCart={onCartForStore} english />
  </div>;
}
