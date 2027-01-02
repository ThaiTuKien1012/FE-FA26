import { useTranslate } from '../../../i18n/LanguageProvider';
import { suggestionReason } from '../customerShelves';
import { themeFor } from '../customerDesign';
import { CustomerSurface } from './CustomerSurface';
import { HomeShelves, useHomeShelves } from './CustomerShelves';
import { useSuggestions } from '../hooks/useSuggestions';
import type { Suggestion } from '../customer.types';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownUp, ArrowRight, ChevronDown, X, SearchX, Store as StoreIcon } from 'lucide-react';
import { APP_BRAND } from '../../../app/branding';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource } from '../customerInteractions';
import type { Placement } from '../customer.types';
import { defaultStoreImage } from '../data/customerBanners';
import { homePrioritySections, matchingProductNames, SECTION_LIMIT, type HomeProduct } from '../customerHomeModel';
import { homeHighlightSections } from '../customerHighlights';
import { useCustomerHome } from '../hooks/useCustomerHome';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { peekSearch } from '../customerSearchHandoff';
import { CustomerHeader } from './CustomerHeader';
import { CustomerProductFilters } from './CustomerProductFilters';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerPagination } from './CustomerPagination';
import { CustomerProductRow } from './CustomerProductRow';
import { CustomerHomeCombos, homeBundlePlacements } from './CustomerHomeBundles';
import { CustomerAddNotice } from './CustomerAddNotice';
import { CustomerCartDialog } from './CustomerCartDialog';
import { ProductImage, StoreImage } from './CustomerMedia';
import { containerClass, ProductCard } from './CustomerCommerce';
import type { CustomerNavigation } from '../customerNavigation';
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
  const t = useTranslate();
  const home = useCustomerHome(initialStoreSlug);
  const { model, filter, visible, filtered } = home;
  const [menuOpen, setMenuOpen] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [addedProduct, setAddedProduct] = useState<{ product: HomeProduct; sequence: number } | null>(null);
  const cartDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!addedProduct) return;
    const timeout = window.setTimeout(() => setAddedProduct(null), 8000);
    return () => window.clearTimeout(timeout);
  }, [addedProduct]);
  // A search typed on another page opens here; show its results once the products are in.
  const searchedElsewhere = useRef(peekSearch() !== '');
  const stores = model?.stores ?? [];
  const selectedStoreSlug = home.selectedStoreSlug;
  const shelves = useHomeShelves(selectedStoreSlug);
  // The list waits for the sections above it. A customer who changes Store inside the list keeps the list and the focus.
  const [keptList, setKeptList] = useState<string | null>(null);
  const listShown = Boolean(model) && (!home.homePending && shelves.settled || keptList === selectedStoreSlug);
  useEffect(() => {
    if (!listShown || !searchedElsewhere.current) return;
    searchedElsewhere.current = false;
    scrollTo('fm-products');
  }, [listShown]);
  const requestedCategory = useRef(Number(new URLSearchParams(window.location.search).get('categoryId')));
  const filterCategory = (category: string) =>
    home.setFilters({ category, query: '', priceRange: 'all', sort: 'default', inStockOnly: false });
  const showList = () => requestAnimationFrame(() => {
    document.getElementById('fm-products-title')?.focus({ preventScroll: true });
    scrollTo('fm-products');
  });
  const showCategory = (category: string) => {
    filterCategory(category);
    showList();
  };
  // The linked category is known once a page of the catalogue holds one of its products.
  const linkedCategory = listShown && selectedStoreSlug === initialStoreSlug
    ? home.products.find(p => p.category?.categoryId === requestedCategory.current)?.category?.name : undefined;
  const openedLink = useRef(false);
  useEffect(() => {
    if (!linkedCategory || openedLink.current) return;
    openedLink.current = true;
    filterCategory(linkedCategory);
    return alignLinkedCatalogue();
  }, [linkedCategory]);
  const selectStore = (slug: string) => {
    setKeptList(document.getElementById('fm-products')?.contains(document.activeElement) ? slug : null);
    home.setStore(slug);
    onSelectStore(slug);
  };
  const selectedStore = stores.find(store => store.storeSlug === selectedStoreSlug);
  // A link to a Store that is not in the public list says so instead of showing an empty or another Store.
  const unknownStore = Boolean(model) && selectedStoreSlug !== null && !selectedStore;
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
  const HeroIcon = themeFor(selectedStore?.industry).icon;
  const productCount = selectedStore?.productCount;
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
            <ProductCard product={product} note={suggestionReason(row, t)} blocked={cart.blocked} keepFocusable iconOnlyAdd showQuantityBadge={false}
              quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
              onOpen={() => { recordCustomerInteraction(user, 'CLICK', source); onProduct(storeSlug, product.productId, source); }}
              onAdd={() => addProduct(product, source)} />
          </div>;
        })}
      </CustomerProductRow>
    </section>;
  };
  const prioritySections = homePrioritySections(selectedHome, t);
  // A Store whose products or home layout did not load is an error, not an empty Store.
  const productsFailed = Boolean(selectedStore) && !home.cataloguePending && !selectedHome?.page;
  const sectionsFailed = Boolean(selectedStore) && !home.homePending && !selectedHome?.home;
  const cartProblem = cart.notice === 'cart.updated' ? undefined : cart.notice;
  const [problemDismissed, setProblemDismissed] = useState(false);
  useEffect(() => { if (!cartProblem) setProblemDismissed(false); }, [cartProblem]);
  const banners = (model?.featured ?? []).filter(product => product.storeSlug === selectedStoreSlug);
  const hasCombos = homeBundlePlacements(selectedHome?.home).length > 0;
  const homeCard = (product: HomeProduct) => <div className="freshora-catalog-product" key={`${product.storeSlug}/${product.productId}`}>
    <ProductCard product={product}
      quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
      onOpen={() => onProduct(product.storeSlug, product.productId)}
      onAdd={() => addProduct(product)}
      blocked={cart.blocked} iconOnlyAdd showQuantityBadge={false} />
  </div>;
  const hotCard = (product: HomeProduct & { placement?: Placement }) => <div className="freshora-hot-product" key={`${product.storeSlug}/${product.productId}`}>
    <span className="freshora-hot-badge">{t('row.featuredBadge')}</span>
    <ProductCard product={product}
      quantity={cart.cart?.items.find(item => item.productId === product.productId)?.quantity ?? 0}
      onOpen={() => {
        const source = placementInteractionSource(product.storeSlug, product.placement, product.productId);
        recordCustomerInteraction(user, 'CLICK', source);
        onProduct(product.storeSlug, product.productId, source);
      }}
      onAdd={() => addProduct(product, placementInteractionSource(product.storeSlug, product.placement, product.productId))}
      blocked={cart.blocked} iconOnlyAdd showQuantityBadge={false} />
  </div>;
  const highlights = homeHighlightSections(model?.storefronts.filter(item => item.store.storeSlug === selectedStoreSlug) ?? [], t);
  const searchMatches = matchingProductNames((model?.products ?? []).filter(product => product.storeSlug === selectedStoreSlug), filter.query).map(product => ({
    key: `${product.storeSlug}/${product.productId}`, label: product.name, detail: product.storeName, imageUrl: product.imageUrl,
  }));

  const storeNotFound = <div className={`${containerClass} freshora-shell customer-empty-state`}>
    <h1>{t('home.notFound')}</h1><p>{t('home.notFoundHint')}</p>
    <button type="button" className="customer-button" onClick={onHome}>{t('home.seeAllStores')}</button>
  </div>;

  return <CustomerSurface industry={selectedStore?.industry} className="customer-shopping customer-home freshora-home">
    {cartProblem && !problemDismissed && <div className="customer-cart-problem" role="alert">
      <p>{t(cartProblem)}</p>
      {cart.signInRequired ? <button type="button" onClick={onLogin}>{t('common.signIn')}</button>
        : cart.needsReload && !cart.pending && <button type="button" onClick={() => void cart.load()}>{t('home.reloadCart')}</button>}
      <button type="button" aria-label={t('home.dismissMessage')} onClick={() => setProblemDismissed(true)}><X size={18} aria-hidden="true" /></button>
    </div>}
    {addedProduct && !cartProblem && <CustomerAddNotice name={addedProduct.product.name} imageUrl={addedProduct.product.imageUrl} storeName={addedProduct.product.storeName} quantity={1} onDismiss={() => setAddedProduct(null)} onCart={() => onCartForStore(addedProduct.product.storeSlug)} />}
    <a className="customer-skip" href="#fm-main">{t('common.skipToMain')}</a>
    <CustomerHeader query={filter.query} setQuery={home.setQuery} onSearch={() => scrollTo('fm-products')} storeSlug={selectedStoreSlug} stores={stores} onStore={selectStore} cartCount={selectedStoreSlug && !unknownStore ? cart.count : null}
      openCart={openQuickCart} onLogin={onLogin} onHome={onHome} user={user} onProfile={onProfile} onLogout={onLogout}
      menuOpen={menuOpen} onToggleMenu={() => setMenuOpen(!menuOpen)} searchSuggestions={searchMatches} suggestionsPending={home.cataloguePending}
      onSuggestionSelect={suggestion => { const [slug, id] = suggestion.key.split('/'); onProduct(slug, Number(id)); }} />
    <div className="customer-navigation-border"><nav className={`${containerClass} customer-navigation ${menuOpen ? 'is-open' : ''}`} aria-label={t('home.navigation')}>
      <div className={`freshora-nav-links ${menuOpen ? 'is-open' : ''}`}>
        <a href="#fm-products" onClick={() => { setMenuOpen(false); setCategoryMenuOpen(false); }}>{t('home.shop')}</a>
        <div className="freshora-store-menu-wrap freshora-category-menu-wrap">
          <button type="button" className={categoryMenuOpen ? 'is-active' : ''} aria-expanded={categoryMenuOpen} aria-controls="freshora-category-menu" onClick={() => { setCategoryMenuOpen(open => !open); }}>{t('home.categories')}</button>
          {categoryMenuOpen && <div id="freshora-category-menu" className="freshora-store-menu freshora-category-menu" aria-label={t('home.chooseCategory')}>
            <strong>{t('home.categoriesAt', { store: selectedStore?.name ?? t('common.thisStore') })}</strong>
            <div className="freshora-current-categories">
              <button type="button" onClick={() => { home.setCategory(null); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>{t('home.allProducts')}</button>
              {home.categories.map(category => <button key={category.name} type="button" onClick={() => { home.setCategory(category.name); setCategoryMenuOpen(false); setMenuOpen(false); scrollTo('fm-products'); }}>{category.name}</button>)}
              {home.categories.length === 0 && <small>{t(home.cataloguePending && !unknownStore ? 'common.loading' : 'home.noCategories')}</small>}
            </div>
          </div>}
        </div>
        {prioritySections.some(section => section.type === 'PROMOTION') && <a className="freshora-hot-sale-link" href="#fm-promotions" onClick={() => { setMenuOpen(false); setCategoryMenuOpen(false); }}>{t('home.hotDeals')}</a>}
        {hasCombos && <a href="#fm-bundles" onClick={() => { setMenuOpen(false); setCategoryMenuOpen(false); }}>{t('home.combos')}</a>}
        <a href="/customer-home" onClick={event => { if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); setMenuOpen(false); onHome(); }}>{t('home.stores')}</a>
      </div>
    </nav></div>
    <main id="fm-main">
      {unknownStore ? storeNotFound : home.error ? <div className={`${containerClass} freshora-shell customer-empty-state`} role="alert">
        <h1>{t('home.failed')}</h1><p>{t('directory.failed')}</p>
        <button type="button" className="customer-button" onClick={home.reload}>{t('common.tryAgain')}</button>
      </div> : <>
      {/* While the Store loads, the introduction keeps its final place without a guessed name. */}
      <section className={`${containerClass} freshora-shell freshora-hero${model ? '' : ' is-loading'}${home.cataloguePending ? ' is-waiting' : ''}${listShown ? '' : ' is-opening'}`} aria-busy={!listShown || home.cataloguePending} aria-labelledby="home-title">
        <div className="freshora-hero-store">
          <div className="freshora-hero-copy">
            {selectedStore?.industry && <span className="freshora-hero-eyebrow">{t(`industry.${selectedStore.industry}`)}</span>}
            <h1 id="home-title" aria-live="polite">{selectedStore?.name}</h1>
            {/* The place of the count is kept, so the text below it does not move when the count arrives. */}
            <p>{productCount != null ? t('home.productTotal', { count: productCount }) + ' '
              : home.cataloguePending && <span className="is-reserved" aria-hidden="true">{t('home.productTotal', { count: 100 })} </span>}
              {t('home.intro')}</p>
            <button className="freshora-primary-button" onClick={() => scrollTo('fm-products')}>{t('home.viewProducts')} <ArrowRight size={18} aria-hidden="true" /></button>
          </div>
          <div className="freshora-hero-art" aria-hidden="true">
            <StoreImage src={selectedStore?.bannerUrl ?? null} alt="" className="freshora-hero-store-image"
              fallback={selectedStore?.industry === 'FOOD_BEVERAGE'
                ? <img src={defaultStoreImage(selectedStore.industry)} alt="" />
                : <HeroIcon strokeWidth={1.3} />} />
          </div>
        </div>
        {home.categories.length > 0 && <div className="store-chips" role="group" aria-label={t('home.productCategories')}>
          <button aria-pressed={!filter.category} onClick={() => { home.setCategory(null); scrollTo('fm-products'); }}>{t('home.allProducts')}</button>
          {home.categories.map(({ name }) => <button key={name} aria-pressed={filter.category === name}
            onClick={() => { home.setCategory(name); scrollTo('fm-products'); }}>{name}</button>)}
        </div>}
      </section>
      {!listShown && <div className={`${containerClass} freshora-shell customer-loading`} role="status">{t('home.loading')}</div>}
      {model && !home.homePending && <>
        {sectionsFailed && <div className={`${containerClass} freshora-shell customer-notice customer-load-failed`} role="alert">{t('home.sectionsFailed')} <button type="button" disabled={home.loading} onClick={home.reload}>{t('common.tryAgain')}</button></div>}
        {suggestionSection(t('row.forYou'), 'FOR_YOU', suggestions.data?.forYou)}
        {prioritySections.map(section => <section key={section.type} id={section.type === 'PROMOTION' ? 'fm-promotions' : undefined} className={`${containerClass} freshora-shell freshora-products`} aria-label={section.title} data-module={section.type}>
          <CustomerProductRow key={selectedStoreSlug} title={section.title} heading={<h2>{section.title}</h2>} count={section.products.length} limit={SECTION_LIMIT}>{section.products.map(homeCard)}</CustomerProductRow>
        </section>)}
        {banners.length > 0 && <section id="fm-banner" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-banner-title" data-module="BANNER">
          <CustomerProductRow key={selectedStoreSlug} title={t('row.featured')} heading={<h2 id="fm-banner-title">{t('row.featured')}</h2>} count={banners.length} limit={SECTION_LIMIT}>{banners.map(hotCard)}</CustomerProductRow>
        </section>}
        {selectedHome && <CustomerHomeCombos key={`combos/${selectedStoreSlug}`} {...selectedHome} storeCart={cart} user={user} loading={home.refreshing} onLogin={onLogin} onReload={home.reload} onBundle={onBundle} onProduct={onProduct} />}
        {suggestionSection(t('row.buyAgain'), 'BUY_AGAIN', suggestions.data?.buyAgain)}
        <CustomerHighlights id="fm-highlights" sections={listShown ? highlights : []} card={homeCard}>
          {selectedStore && <HomeShelves key={selectedStore.storeSlug} rows={shelves.rows}
            className={`${containerClass} freshora-shell freshora-products`} onView={showCategory}
            slug={selectedStore.storeSlug} items={cart.cart?.items ?? []} blocked={cart.blocked}
            onProduct={id => onProduct(selectedStore.storeSlug, id)}
            onAdd={p => addProduct({ ...p, storeSlug: selectedStore.storeSlug, storeName: selectedStore.name })} />}
        </CustomerHighlights>
      </>}
      {listShown && <>
        <section id="fm-products" className={`${containerClass} freshora-shell freshora-products`} aria-labelledby="fm-products-title">
          <div className="freshora-section-heading"><div><h2 id="fm-products-title" tabIndex={-1}>{t('home.productsAt', { store: selectedStore?.name ?? t('common.thisStore') })}</h2><p>{t('home.productsHint')}</p></div></div>
          {productsFailed ? <div className="customer-empty-state" role="alert"><h3>{t('home.productsFailed')}</h3><button type="button" className="customer-button" disabled={home.loading} onClick={home.reload}>{t('common.tryAgain')}</button></div> : <>
          <div className="catalog-toolbar">
            <span className="catalog-result-count" aria-live="polite">{home.cataloguePending ? t('home.productsLoading') : t('common.productCount', { count: filtered.length })}</span>
            <div className="catalog-toolbar-controls">
              <label className="catalog-select catalog-store-select">
                <StoreIcon size={17} aria-hidden="true" />
                <select aria-label={t('home.chooseStore')} value={selectedStoreSlug ?? ''} onChange={event => selectStore(event.target.value)}>
                  {stores.map(store => <option key={store.storeSlug} value={store.storeSlug}>{store.name}</option>)}
                </select>
                <ChevronDown className="catalog-select-arrow" size={15} aria-hidden="true" />
              </label>
              <label className="catalog-select catalog-sort-select">
                <ArrowDownUp size={16} aria-hidden="true" />
                <select aria-label={t('home.sort')} value={filter.sort ?? 'default'} onChange={event => home.setSort(event.target.value as NonNullable<typeof filter.sort>)}>
                  <option value="default">{t('home.sortBy')}</option>
                  <option value="priceAsc">{t('home.priceAsc')}</option>
                  <option value="priceDesc">{t('home.priceDesc')}</option>
                  <option value="name">{t('home.nameAsc')}</option>
                </select>
                <ChevronDown className="catalog-select-arrow" size={15} aria-hidden="true" />
              </label>
              <CustomerProductFilters filter={filter} categories={home.categories} onApply={home.setFilters} />
            </div>
          </div>
          {home.hasFilters && <div className="catalog-active-filters">
            {filter.category && <span>{filter.category}</span>}
            {filter.priceRange && filter.priceRange !== 'all' && <span>{t(`filter.${filter.priceRange}`)}</span>}
            {filter.inStockOnly && <span>{t('common.inStock')}</span>}
            <button type="button" onClick={home.reset}>{t('home.clearFilters')} <X size={13} aria-hidden="true" /></button>
          </div>}
          {home.listPending ? <div className="catalog-waiting" aria-hidden="true" />
            : <div className="fm-products-grid customer-product-grid freshora-products-grid">{visible.map(homeCard)}</div>}
          {!home.cataloguePending && !filtered.length && <div className="customer-empty-state"><span className="customer-empty-icon"><SearchX size={24} aria-hidden="true" /></span><h3>{t(home.products.length === 0 ? 'home.noProductsYet' : 'home.noProductsFound')}</h3><button className="customer-button" onClick={home.reset}>{t('home.browseAll')}</button></div>}
          {home.cataloguePending ? !home.listPending && <div className="customer-home-pagination" aria-hidden="true">{t('home.productsLoading')}</div>
            : <CustomerPagination page={home.page} total={home.totalPages} onPage={page => { home.setPage(page); showList(); }} />}
          </>}
        </section>
      </>}
      </>}
    </main>
    <footer className="customer-footer"><div className={containerClass}><strong>{APP_BRAND.name}</strong><p>{t('common.footer')}</p><button onClick={() => selectedStoreSlug && !unknownStore ? onCartForStore(selectedStoreSlug) : onCart?.()}>{t('common.viewCart')}</button></div></footer>
    <CustomerCartDialog user={user} dialogRef={cartDialog} storeName={selectedStore?.name ?? cart.cart?.store.name ?? t('common.yourStore')} state={cart} onLogin={onLogin} onFullCart={() => { if (selectedStoreSlug) onCartForStore(selectedStoreSlug); }} onNavigateCart={onCartForStore} />
  </CustomerSurface>;
}
