import { CustomerSurface } from './CustomerSurface';
import { HomeShelves, useHomeShelves } from './CustomerShelves';
import { useSuggestions } from '../hooks/useSuggestions';
import type { Suggestion } from '../customer.types';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownUp, ArrowLeft, ArrowRight, ChevronDown, X, PackageCheck, SearchX, Store as StoreIcon, Tag } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource } from '../customerInteractions';
import type { Placement } from '../customer.types';
import { defaultStoreImage } from '../data/customerBanners';
import { homeCategories, homePrioritySections, matchingProductNames, type HomeProduct } from '../customerHomeModel';
import { homeHighlightSections } from '../customerHighlights';
import { useCustomerHome } from '../hooks/useCustomerHome';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { peekSearch } from '../customerSearchHandoff';
import { CustomerHeader } from './CustomerHeader';
import { CustomerProductFilters } from './CustomerProductFilters';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerProductRow } from './CustomerProductRow';
import { CustomerHomeBundles, homeBundlePlacements } from './CustomerHomeBundles';
import { CustomerAddNotice } from './CustomerAddNotice';
import { CustomerCartDialog } from './CustomerCartDialog';
import { ProductImage, StoreImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
import '../customer-shopping.css';
import '../customer-freshora.css';

type Props = CustomerNavigation & { initialStoreSlug?: string | null; onSelectStore: (storeSlug: string) => void; onProduct: (storeSlug: string, productId: number, source?: InteractionSource) => void; onBundle: (storeSlug: string, blockNo: number, source?: InteractionSource) => void; onCartForStore: (storeSlug: string | null) => void };
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });

const revealSuggestionFocus = (node: HTMLElement) =>
  node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });

// A refresh or a scroll can move the focused Add button out of view between keystrokes.
// Enter activates a button on key down, Space on key up, so both events are guarded.
function guardSuggestionAdd(event: KeyboardEvent<HTMLElement>) {
  const button = event.target;
  if ((event.key !== 'Enter' && event.key !== ' ') || !(button instanceof HTMLButtonElement) || !button.matches('.fm-add-cart')) return;
  const rect = button.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
  if (!button.contains(hit)) {
    event.preventDefault();
    button.dataset.unseen = '';
    revealSuggestionFocus(button);
  } else if (event.repeat || (event.type === 'keyup' && 'unseen' in button.dataset)) event.preventDefault();
  // The press that only revealed the button must not add on release.
  if (event.type === 'keyup') delete button.dataset.unseen;
}

// A detail link may reach the catalogue before suggestions have rendered above it.
function alignLinkedCatalogue() {
  const list = document.getElementById('fm-products');
  const heading = document.getElementById('fm-products-title');
  const main = list?.closest('main');
  if (!list || !heading || !main) return;
  const listeners = new AbortController();
  const align = () => list.scrollIntoView({ block: 'start', behavior: 'instant' });
  const observer = new ResizeObserver(() => {
    if (heading.getBoundingClientRect().top <= 120) return;
    cancel();
    align();
  });
  const cancel = () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    listeners.abort();
  };
  const frame = requestAnimationFrame(() => {
    heading.focus({ preventScroll: true });
    align();
    const initial = window.scrollY;
    window.addEventListener('scroll', () => {
      if (window.scrollY !== initial) cancel();
    }, { signal: listeners.signal, passive: true });
    observer.observe(main);
  });
  for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    window.addEventListener(event, cancel, { signal: listeners.signal, passive: true });
  }
  return cancel;
}

export function CustomerHomeView({ user, onLogin, onHome, onProfile, onLogout, onProduct, onBundle, onCart, onCartForStore, initialStoreSlug, onSelectStore }: Props) {
  const home = useCustomerHome(initialStoreSlug);
  const { model, filter, visible, filtered } = home;
  const [menuOpen, setMenuOpen] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [addedProduct, setAddedProduct] = useState<{ product: HomeProduct; sequence: number } | null>(null);
  const cartDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.title; document.title = APP_BRAND.customerTitle; return () => { document.title = previous; }; }, []);
  useEffect(() => {
    if (!addedProduct) return;
    const timeout = window.setTimeout(() => setAddedProduct(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [addedProduct]);
  // A search typed on another page opens here; show its results once the products are in.
  const searchedElsewhere = useRef(peekSearch() !== '');
  useEffect(() => {
    if (!model || !searchedElsewhere.current) return;
    searchedElsewhere.current = false;
    scrollTo('fm-products');
  }, [model]);

  const stores = model?.stores ?? [];
  const selectedStoreSlug = home.selectedStoreSlug;
  const shelfRows = useHomeShelves(selectedStoreSlug);
  const requestedCategory = useRef(Number(new URLSearchParams(window.location.search).get('categoryId')));
  const filterCategory = (category: string) =>
    home.setFilters({ category, query: '', priceRange: 'all', sort: 'default', inStockOnly: false });
  const showCategory = (category: string) => {
    filterCategory(category);
    requestAnimationFrame(() => {
      document.getElementById('fm-products-title')?.focus({ preventScroll: true });
      scrollTo('fm-products');
    });
  };
  useEffect(() => {
    if (!requestedCategory.current || !model || selectedStoreSlug !== initialStoreSlug) return;
    const product = model.products.find(p => p.storeSlug === selectedStoreSlug && p.category?.categoryId === requestedCategory.current);
    if (!product?.category) return;
    requestedCategory.current = 0;
    filterCategory(product.category.name);
    return alignLinkedCatalogue();
  }, [model, selectedStoreSlug, initialStoreSlug]);
  const selectStore = (slug: string) => { home.setStore(slug); onSelectStore(slug); };
  const selectedStore = stores.find(store => store.storeSlug === selectedStoreSlug);
  // A link to a Store that is not in the public list says so instead of showing an empty or another Store.
  const unknownStore = stores.length > 0 && selectedStoreSlug !== null && !selectedStore;
  const cart = useCustomerCart(unknownStore ? '' : selectedStoreSlug ?? '', user);
  const openQuickCart = () => {
    if (!selectedStoreSlug || unknownStore) { onCart?.(); return; }
    if (user?.role !== 'End-Customer') { onCartForStore(selectedStoreSlug); return; }
    void cart.load();
    if (!cartDialog.current?.open) cartDialog.current?.showModal();
  };
  const addProduct = (product: HomeProduct, source?: InteractionSource) => {
    recordCustomerInteraction(user, 'ADD_TO_CART_CLICK', source);
    if (!user) { onLogin(); return Promise.resolve(false); }
    const finish = personalised ? suggestions.adding(product.productId) : undefined;
    return cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 }).then(error => {
      if (!error) setAddedProduct(previous => ({ product, sequence: (previous?.sequence ?? 0) + 1 }));
      return !error;
    }).finally(finish);
  };
  const activeHeroStore = selectedStore;
  const selectedHome = model?.storefronts.find(item => item.store.storeSlug === selectedStoreSlug);
  const personalised = selectedHome?.home?.personalisation && (!user || user.role === 'End-Customer');
  const suggestions = useSuggestions(personalised ? selectedStoreSlug ?? undefined : undefined, user, cart.cart);
  // Enter, Space and screen readers press a button with a click count of 0; a mouse or a finger counts 1 or more.
  const byKeyboard = useRef(true);
  const suggestionKeys = (event: KeyboardEvent<HTMLElement>) => { byKeyboard.current = true; guardSuggestionAdd(event); };
  // Capture the row before React removes the card. Other rows are never Add targets.
  const keepSuggestionFocus = useCallback((card: HTMLDivElement | null) => () => {
    // After a mouse or finger press, neither the focus nor the page moves.
    if (!byKeyboard.current || !card?.contains(document.activeElement)) return;
    const row = card.parentElement;
    const section = card.closest('section');
    if (!row || !section) return;
    const index = Array.from(row.children).indexOf(card);
    const headings: HTMLElement[] = [];
    for (let next = section.nextElementSibling; next; next = next.nextElementSibling) {
      const heading = next.querySelector('h2');
      if (heading) headings.push(heading);
    }
    queueMicrotask(() => {
      if (document.activeElement !== document.body) return;
      const buttons = row.isConnected ? row.querySelectorAll<HTMLButtonElement>('.fm-add-cart:not(:disabled)') : [];
      const target = buttons[Math.min(index, buttons.length - 1)] ?? headings.find(node => node.getClientRects().length);
      if (!target) return;
      if (target.tagName === 'H2') target.tabIndex = -1;
      target.focus({ preventScroll: true });
      revealSuggestionFocus(target);
    });
  }, []);
  const suggestionSection = (title: string, type: 'FOR_YOU' | 'BUY_AGAIN', rows?: Suggestion[]) => {
    if (!selectedStore || !personalised || !rows?.length) return null;
    const storeSlug = selectedStore.storeSlug;
    return <section className={`${containerClass} freshora-shell freshora-products`} aria-label={title} onKeyDown={suggestionKeys} onKeyUp={suggestionKeys} onClickCapture={event => { byKeyboard.current = event.detail === 0; }}>
      <CustomerProductRow key={storeSlug} title={title} count={rows.length} heading={<h2>{title}</h2>}>
        {rows.map(row => {
          const product = { ...row.product, storeSlug, storeName: selectedStore.name };
          const source = row.interactionKey ? { storeSlug, placementType: type, productId: product.productId,
            interactionKey: row.interactionKey } : undefined;
          return <div className="freshora-catalog-product" data-suggestion={product.productId} key={product.productId} ref={keepSuggestionFocus}>
            <ProductCard product={product} note={row.reason} blocked={cart.blocked} keepFocusable iconOnlyAdd english showQuantityBadge={false}
              quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
              onOpen={() => { recordCustomerInteraction(user, 'CLICK', source); onProduct(storeSlug, product.productId, source); }}
              onAdd={() => addProduct(product, source)} />
          </div>;
        })}
      </CustomerProductRow>
    </section>;
  };
  const prioritySections = homePrioritySections(selectedHome);
  // A Store whose products or home layout did not load is an error, not an empty Store.
  const productsFailed = Boolean(selectedHome && !selectedHome.page);
  const sectionsFailed = Boolean(selectedHome && !selectedHome.home);
  const cartProblem = cart.message === 'Cart updated.' ? '' : cart.message;
  const [problemDismissed, setProblemDismissed] = useState(false);
  useEffect(() => { if (!cartProblem) setProblemDismissed(false); }, [cartProblem]);
  const banners = (model?.featured ?? []).filter(product => product.storeSlug === selectedStoreSlug);
  const bundles = model?.storefronts.filter(item => item.store.storeSlug === selectedStoreSlug && homeBundlePlacements(item.home).length > 0) ?? [];
  const homeCard = (product: HomeProduct) => <div className="freshora-catalog-product" key={`${product.storeSlug}/${product.productId}`}>
    <ProductCard product={product}
      quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
      onOpen={() => onProduct(product.storeSlug, product.productId)}
      onAdd={() => addProduct(product)}
      blocked={cart.blocked} iconOnlyAdd showQuantityBadge={false} english />
  </div>;
  const hotCard = (product: HomeProduct & { placement?: Placement }) => <div className="freshora-hot-product" key={`${product.storeSlug}/${product.productId}`}>
    <span className="freshora-hot-badge">Featured</span>
    <ProductCard product={product}
      quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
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

  return <CustomerSurface industry={selectedStore?.industry} className="customer-shopping customer-home freshora-home">
    {cartProblem && !problemDismissed && <div className="customer-cart-problem" role="alert">
      <p>{cartProblem}</p>
      {cart.signInRequired ? <button type="button" onClick={onLogin}>Sign in</button>
        : cart.needsReload && !cart.pending && <button type="button" onClick={() => void cart.load()}>Reload cart</button>}
      <button type="button" aria-label="Dismiss message" onClick={() => setProblemDismissed(true)}><X size={18} aria-hidden="true" /></button>
    </div>}
    {addedProduct && !cartProblem && <CustomerAddNotice name={addedProduct.product.name} imageUrl={addedProduct.product.imageUrl} storeName={addedProduct.product.storeName} quantity={1} onDismiss={() => setAddedProduct(null)} onCart={() => onCartForStore(addedProduct.product.storeSlug)} />}
    <a className="customer-skip" href="#fm-main">Skip to main content</a>
    <CustomerHeader query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} storeSlug={selectedStoreSlug} stores={stores} onStore={selectStore} cartCount={selectedStoreSlug && !unknownStore ? cart.count : null}
      openCart={openQuickCart} onLogin={onLogin} onHome={onHome} user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} searchSuggestions={searchMatches}
      onSuggestionSelect={suggestion => { const [slug, id] = suggestion.key.split('/'); onProduct(slug, Number(id)); }} english />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
      <div className={`freshora-nav-links ${menuOpen ? 'is-open' : ''}`}>
        {[['Shop', 'fm-products']].map(([label, id]) =>
          <a key={id} href={`#${id}`} onClick={() => { setMenuOpen(false); setCategoryMenuOpen(false); }}>{label}</a>)}
        <div className="freshora-store-menu-wrap freshora-category-menu-wrap">
          <button type="button" className={categoryMenuOpen ? 'is-active' : ''} aria-expanded={categoryMenuOpen} aria-controls="freshora-category-menu" onClick={() => { setCategoryMenuOpen(open => !open); }}>Categories</button>
          {categoryMenuOpen && <div id="freshora-category-menu" className="freshora-store-menu freshora-category-menu" aria-label="Choose a category">
            <strong>Categories at {selectedStore?.name ?? 'this store'}</strong>
            <div className="freshora-current-categories">
              <button type="button" onClick={() => { home.setCategory(null); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>All products</button>
              {home.categories.map(category => <button key={category.name} type="button" onClick={() => { home.setCategory(category.name); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>{category.name}</button>)}
              {home.categories.length === 0 && <small>No categories available yet.</small>}
            </div>
          </div>}
        </div>
        {prioritySections.some(section => section.type === 'PROMOTION') && <a className="freshora-hot-sale-link" href="#fm-promotions" onClick={() => { setMenuOpen(false); setCategoryMenuOpen(false); }}>Hot Deals</a>}
        {bundles.length > 0 && <a href="#fm-bundles" onClick={() => { setMenuOpen(false); setCategoryMenuOpen(false); }}>Combos</a>}
        <a href="/customer-home" onClick={event => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); setMenuOpen(false); onHome(); }}>Stores</a>
      </div>
    </nav></div>
    <main id="fm-main">
      {unknownStore ? <div className={`${containerClass} freshora-shell customer-empty-state`}>
        <h1>Store not found</h1><p>This store is not available.</p>
        <button type="button" className="customer-button" onClick={onHome}>See all stores</button>
      </div> : <>
      <section className={`${containerClass} freshora-shell freshora-hero freshora-hero-store`} aria-labelledby="home-title">
        <div className="freshora-hero-copy">
          <span className="freshora-hero-eyebrow">YOUR STORE, YOUR PICKS</span>
          <h1 id="home-title" aria-live="polite">{activeHeroStore?.name ?? 'Fresh groceries'}</h1>
          <p>{activeHeroStore?.productCount ? `Discover ${activeHeroStore.productCount} ${activeHeroStore.productCount === 1 ? 'product' : 'products'} for your everyday shop.` : 'Find your everyday favorites in this store.'}</p>
          <div className="freshora-hero-actions">
            <button className="freshora-primary-button" onClick={() => scrollTo('fm-products')}>View products <ArrowRight size={18} aria-hidden="true" /></button>
            <button className="freshora-hero-secondary" onClick={() => { setCategoryMenuOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Browse categories <ArrowRight size={17} aria-hidden="true" /></button>
          </div>
        </div>
        <div className="freshora-hero-art" aria-hidden="true"><StoreImage src={activeHeroStore?.bannerUrl ?? null} alt="" className="freshora-hero-store-image" fallback={<img src={defaultStoreImage(activeHeroStore?.industry)} alt="" />} /></div>
        {stores.length > 1 && <div className="freshora-banner-controls" aria-label="Choose store">
            <button aria-label="Previous store" onClick={() => selectStore(stores[(stores.findIndex(store => store.storeSlug === selectedStoreSlug) - 1 + stores.length) % stores.length].storeSlug)}><ArrowLeft size={17} /></button>
            <span>{stores.findIndex(store => store.storeSlug === selectedStoreSlug) + 1} / {stores.length}</span>
            <button aria-label="Next store" onClick={() => selectStore(stores[(stores.findIndex(store => store.storeSlug === selectedStoreSlug) + 1) % stores.length].storeSlug)}><ArrowRight size={17} /></button>
          </div>}
      </section>
      {home.loading && <div className={`${containerClass} freshora-shell customer-loading`} role="status">Finding fresh picks for you…</div>}
      {home.error && <div className={`${containerClass} freshora-shell customer-notice`} role="alert">We could not load the stores right now. <button onClick={home.reload}>Try again</button></div>}
      {model && <>
        {sectionsFailed && <div className={`${containerClass} freshora-shell customer-notice customer-load-failed`} role="alert">We could not load this store’s offers and picks. <button type="button" disabled={home.loading} onClick={home.reload}>Try again</button></div>}
        {suggestionSection('For you', 'FOR_YOU', suggestions.data?.forYou)}
        {prioritySections.map(section => <section key={section.type} id={section.type === 'PROMOTION' ? 'fm-promotions' : undefined} className={`${containerClass} freshora-shell freshora-products`} aria-label={section.title} data-module={section.type}>
          <CustomerProductRow key={selectedStoreSlug} title={section.title} heading={<h2>{section.title}</h2>} count={section.products.length}>{section.products.map(homeCard)}</CustomerProductRow>
        </section>)}
        {banners.length > 0 && <section id="fm-banner" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-banner-title" data-module="BANNER">
          <CustomerProductRow key={selectedStoreSlug} title="Featured products" heading={<h2 id="fm-banner-title">Featured products</h2>} count={banners.length}>{banners.map(hotCard)}</CustomerProductRow>
        </section>}
        {bundles.length > 0 && <section id="fm-bundles" className="freshora-combos" aria-labelledby="fm-bundles-title" data-module="BUNDLE"><div className={`${containerClass} freshora-shell`}>
          <div className="freshora-section-heading"><div><h2 id="fm-bundles-title">Combos</h2><p>Good products, picked together by this store.</p></div></div>
          <div className="freshora-combo-content"><div className="freshora-combo-intro"><div className="freshora-combo-intro-copy"><span>BETTER TOGETHER</span><h3>Good things go together.</h3><p>Explore ready-made combos from this store.</p></div><img src={defaultStoreImage(selectedStore?.industry)} alt="" loading="lazy" /></div>
            <CustomerHomeBundles bundles={bundles} storeCart={cart} user={user} loading={home.loading} onLogin={onLogin} onReload={home.reload} onBundle={onBundle} onProduct={onProduct} />
          </div>
        </div></section>}
        {suggestionSection('Buy again', 'BUY_AGAIN', suggestions.data?.buyAgain)}
        {selectedStore && <HomeShelves key={selectedStore.storeSlug} rows={shelfRows}
          className={`${containerClass} freshora-shell freshora-products`} onView={showCategory}
          slug={selectedStore.storeSlug} items={cart.cart?.items ?? []} blocked={cart.blocked}
          onProduct={id => onProduct(selectedStore.storeSlug, id)}
          onAdd={p => addProduct({ ...p, storeSlug: selectedStore.storeSlug, storeName: selectedStore.name })} />}
        <section id="fm-products" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-products-title">
          <div className="freshora-section-heading"><div><h2 id="fm-products-title" tabIndex={-1}>Products at {selectedStore?.name ?? 'this store'}</h2><p>Explore products and current prices from this store.</p></div></div>
          {productsFailed ? <div className="customer-empty-state" role="alert"><h3>Could not load the products</h3><button type="button" className="customer-button" disabled={home.loading} onClick={home.reload}>Try again</button></div> : <>
          <div className="catalog-toolbar">
            <span className="catalog-result-count" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'product' : 'products'}</span>
            <div className="catalog-toolbar-controls">
              <label className="catalog-select catalog-store-select">
                <StoreIcon size={17} aria-hidden="true" />
                <select aria-label="Choose store" value={selectedStoreSlug ?? ''} onChange={event => selectStore(event.target.value)}>
                  {stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}
                </select>
                <ChevronDown className="catalog-select-arrow" size={15} aria-hidden="true" />
              </label>
              <label className="catalog-select catalog-sort-select">
                <ArrowDownUp size={16} aria-hidden="true" />
                <select aria-label="Sort products" value={filter.sort ?? 'default'} onChange={event => home.setSort(event.target.value as NonNullable<typeof filter.sort>)}>
                  <option value="default">Sort by</option>
                  <option value="priceAsc">Price: low to high</option>
                  <option value="priceDesc">Price: high to low</option>
                  <option value="name">Name: A–Z</option>
                </select>
                <ChevronDown className="catalog-select-arrow" size={15} aria-hidden="true" />
              </label>
              <CustomerProductFilters filter={filter} categories={home.categories} onApply={home.setFilters} />
            </div>
          </div>
          {home.hasFilters && <div className="catalog-active-filters">
            {filter.category && <span>{filter.category}</span>}
            {filter.priceRange && filter.priceRange !== 'all' && <span>{{ under50: 'Under 50,000 ₫', '50to100': '50,000 – 100,000 ₫', '100to200': '100,000 – 200,000 ₫', over200: '200,000 ₫ and above' }[filter.priceRange]}</span>}
            {filter.inStockOnly && <span>In stock</span>}
            <button type="button" onClick={home.reset}>Clear filters <X size={13} aria-hidden="true" /></button>
          </div>}
          <div className="fm-products-grid customer-product-grid freshora-products-grid">{visible.map(homeCard)}</div>
          {!filtered.length && <div className="customer-empty-state"><span className="customer-empty-icon"><SearchX size={24} aria-hidden="true" /></span><h3>{home.products.length === 0 ? 'No products yet' : 'No products found'}</h3><button className="customer-button" onClick={home.reset}>Browse all products</button></div>}
          {home.totalPages > 1 && <nav className="customer-home-pagination" aria-label="Product pages">
            <button disabled={home.page === 1} onClick={() => home.setPage(home.page - 1)} aria-label="Previous page"><ArrowLeft size={17} /> Previous</button>
            <span aria-live="polite">Page {home.page} of {home.totalPages}</span>
            <button disabled={home.page === home.totalPages} onClick={() => home.setPage(home.page + 1)} aria-label="Next page">Next <ArrowRight size={17} /></button>
          </nav>}
          </>}
        </section>
        <CustomerHighlights id="fm-highlights" sections={highlights} card={homeCard} homepage />
        <section className={`${containerClass} freshora-shell freshora-benefits`} aria-label="Shopping with us">
          <div><StoreIcon size={22} /><strong>Local stores</strong><p>Browse products from the stores around you.</p></div>
          <div><Tag size={22} /><strong>Current prices</strong><p>See product prices from each store.</p></div>
          <div><PackageCheck size={22} /><strong>Shop together</strong><p>Discover combinations picked by stores.</p></div>
        </section>
      </>}
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>Discover more from the stores you love.</p><button onClick={() => selectedStoreSlug && !unknownStore ? onCartForStore(selectedStoreSlug) : onCart?.()}>View cart</button></div></footer>
    <CustomerCartDialog user={user} dialogRef={cartDialog} storeName={selectedStore?.name ?? cart.cart?.store.name ?? 'Your store'} state={cart} onLogin={onLogin} onFullCart={() => { if (selectedStoreSlug) onCartForStore(selectedStoreSlug); }} onNavigateCart={onCartForStore} english />
  </CustomerSurface>;
}
