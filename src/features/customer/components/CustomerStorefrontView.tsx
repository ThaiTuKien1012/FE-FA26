import { useCallback, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronRight, Package, Store } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import { CustomerApiError, customerApi, isStoreSlug } from '../customer.api';
import type { Placement, StoreProduct, StoreSummary } from '../customer.types';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { useSavedCustomerProducts } from '../hooks/useSavedCustomerProducts';
import { CustomerHeader } from './CustomerHeader';
import { CustomerCartDialog } from './CustomerCartDialog';
import { containerClass, ProductCard, SectionHeading } from './CustomerCommerce';
import { StoreImage } from './CustomerMedia';
import { highlightSections } from '../customerHighlights';
import { CustomerHighlights } from './CustomerHighlights';
import { CustomerDefaultCatalog, CustomerRecommendations } from './CustomerRecommendations';
import { CustomerComboDetailView } from './CustomerComboDetailView';
import { CustomerBundleResult, CustomerComboCard, CustomerFeaturedBanners } from './CustomerPlacementModules';
import { featuredBannerProducts, storeCombos } from '../customerRecommendationPlacements';
import { matchingProductNames } from '../customerHomeModel';
import '../customer-freshora.css';
import '../customer-store.css';
export { StoreImage } from './CustomerMedia';

export interface CustomerNavigation {
  user?: AuthUser | null;
  onLogout: () => void;
  onProfile: () => void;
  onHome: () => void;
  onLogin: () => void;
  onStore: (slug: string | null) => void;
  onRegister?: () => void;
  onCart?: () => void;
}

interface Props extends CustomerNavigation {
  storeSlug: string | null;
  bundleNo?: number | null;
  onBundle: (blockNo: number) => void;
  onProduct: (id: number) => void;
}

export function CustomerStorefrontView(props: Props) {
  const stores = useCustomerResource(customerApi.stores);
  if (props.storeSlug && props.bundleNo) return <CustomerComboDetailView key={`${props.storeSlug}/${props.bundleNo}`} {...props} storeSlug={props.storeSlug} blockNo={props.bundleNo} />;
  return <div className="customer-shopping customer-storefront" lang="en">
    <a className="absolute -top-25 left-4 z-100 bg-white p-3 focus:top-2" href="#shop-main">Skip to main content</a>
    {props.storeSlug ? <SelectedStore key={props.storeSlug} {...props} storeSlug={props.storeSlug} stores={stores.data ?? []} /> : <>
      <CustomerHeader query="" savedCount={0} savedOnly={false} cartCount={null} openCart={props.onCart} showSignInLabel {...props} />
      <main id="shop-main" className={`${containerClass} py-9`}>
        <SectionHeading id="shop-stores-title" title="Explore stores" />
        {stores.loading && <p role="status">Loading stores…</p>}
        {stores.error && <StoreMessage text={stores.error.message} retry={stores.reload} />}
        {stores.data?.length === 0 && <p role="status">No stores are open right now.</p>}
        <div className="storefront-store-grid grid grid-cols-4 gap-3 max-[800px]:grid-cols-2 max-[580px]:gap-2">
          {stores.data?.map(store => <button key={store.storeSlug} onClick={() => props.onStore(store.storeSlug)}
            className="storefront-store-card flex min-w-0 flex-col gap-3 rounded-xl border border-[#e8edeb] bg-white p-3 text-left hover:border-[#b5d7c7] hover:bg-[#f7fbf8]">
            <span className="flex w-full items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#edf7f1] text-[#088178]">
                <StoreImage key={store.iconUrl} src={store.iconUrl} alt={`Logo for ${store.name}`}
                  className="size-full object-cover" fallback={<Store size={21} aria-hidden="true" />} />
              </span>
              <span className="min-w-0 break-words font-semibold">{store.name}</span><ChevronRight className="ml-auto shrink-0 text-[#088178]" size={16} />
            </span>
            <StoreImage key={store.bannerUrl} src={store.bannerUrl} alt={`Cover image for ${store.name}`}
              className="h-16 w-full rounded-lg object-cover" />
          </button>)}
        </div>
      </main>
    </>}
  </div>;
}

function SelectedStore({ storeSlug, stores, onStore, onProduct, onBundle, ...navigation }: Props & {
  storeSlug: string; stores: StoreSummary[];
}) {
  const home = useCustomerResource(useCallback(signal => isStoreSlug(storeSlug) ? customerApi.home(storeSlug, signal) : Promise.reject(new CustomerApiError(404)), [storeSlug]));
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<number>();
  const [sort, setSort] = useState<'name' | 'price-asc' | 'price-desc'>('name');
  const [page, setPage] = useState(0);
  const [savedOnly, setSavedOnly] = useState(false);
  const { saved, toggle } = useSavedCustomerProducts();
  const dialog = useRef<HTMLDialogElement>(null);
  const storeReady = Boolean(home.data);
  const requestProducts = useCallback((signal: AbortSignal) => storeReady
    ? customerApi.products(storeSlug, { search, categoryId, page, pageSize: 20,
      sortBy: sort === 'name' ? 'name' : 'sellingPrice', sortDirection: sort === 'price-desc' ? 'desc' : 'asc' }, signal)
    : Promise.resolve(undefined), [storeSlug, storeReady, search, categoryId, page, sort]);
  const products = useCustomerResource(requestProducts);
  const hasFullCatalog = home.data?.fallbackType === 'DEFAULT_CATALOG';
  const loadCategoryOptions = useCallback(async (signal: AbortSignal) => {
    const categories = new Map<number, string>();
    if (!storeReady || hasFullCatalog) return categories;
    // A campaign home contains only placed products. Read the unfiltered Store catalog for its category options.
    for (let page = 0; ; page++) {
      const data = await customerApi.products(storeSlug, { page, pageSize: 100 }, signal);
      for (const { category } of data.items) if (category) categories.set(category.categoryId, category.name);
      if (data.items.length === 0 || (data.page + 1) * data.pageSize >= data.totalElements) return categories;
    }
  }, [storeReady, hasFullCatalog, storeSlug]);
  const catalogCategories = useCustomerResource(loadCategoryOptions);
  const cart = useCustomerCart(isStoreSlug(storeSlug) ? storeSlug : '', navigation.user);
  // The combo whose add result is shown in the combo section; any other cart action clears it.
  const [comboFeedback, setComboFeedback] = useState<Placement | null>(null);
  const store = home.data?.store;
  const openCart = () => {
    if (!navigation.user) navigation.onLogin();
    else { setComboFeedback(null); void cart.load(); dialog.current?.showModal(); }
  };
  const add = (product: StoreProduct) => {
    if (product.availability !== 'AVAILABLE') return;
    if (!navigation.user) navigation.onLogin();
    else { setComboFeedback(null); void cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 }); }
  };
  const savedKey = (id: number) => `${storeSlug}/${id}`;
  const card = (product: StoreProduct) => <ProductCard key={product.productId} product={product}
    saved={saved.includes(savedKey(product.productId))} onSave={() => toggle(savedKey(product.productId))}
    quantity={cart.cart?.items.find(line => line.productId === product.productId)?.quantity ?? 0}
    onOpen={() => onProduct(product.productId)} onAdd={() => add(product)} blocked={cart.blocked || home.loading || products.loading} />;
  const categoryOptions = new Map(home.data?.catalog.flatMap(group => group.categoryId === null ? [] : [[group.categoryId, group.name]]));
  catalogCategories.data?.forEach((name, id) => categoryOptions.set(id, name));
  for (const item of products.data?.items ?? []) if (item.category) categoryOptions.set(item.category.categoryId, item.category.name);
  const visible = products.data?.items.filter(item => !savedOnly || saved.includes(savedKey(item.productId))) ?? [];
  const categories = [...categoryOptions];
  const highlights = highlightSections(home.data);
  const combos = storeCombos(home.data);
  const featured = featuredBannerProducts(home.data);
  // BANNER and BUNDLE have their own sections; "Discover more" keeps the other placements.
  const featuredHome = home.data && { ...home.data, zones: home.data.zones.filter(zone => zone.name !== 'BUNDLE' && zone.name !== 'BANNER') };
  const addCombo = (placement: Placement) => {
    if (!navigation.user) { navigation.onLogin(); return; }
    if (!placement.bundleKey) return;
    setComboFeedback(placement);
    void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') home.reload();
    });
  };
  const searchableProducts = new Map<number, StoreProduct>();
  home.data?.catalog.forEach(group => group.products.forEach(product => searchableProducts.set(product.productId, product)));
  home.data?.zones.forEach(zone => zone.placements.forEach(placement => placement.products.forEach(product => searchableProducts.set(product.productId, product))));
  products.data?.items.forEach(product => searchableProducts.set(product.productId, product));
  const searchMatches = matchingProductNames([...searchableProducts.values()], query).map(product => ({
    key: String(product.productId), label: product.name, detail: store?.name, imageUrl: product.imageUrl,
  }));
  return <>
    <CustomerHeader {...navigation} query={query} setQuery={store ? setQuery : undefined}
      onSearch={() => { setSearch(query.trim()); setPage(0); document.getElementById('shop-products')?.scrollIntoView(); }}
      searchSuggestions={searchMatches} onSuggestionSelect={suggestion => onProduct(Number(suggestion.key))}
      savedCount={saved.filter(item => item.startsWith(`${storeSlug}/`)).length} savedOnly={savedOnly}
      toggleSavedOnly={store ? () => { setSavedOnly(!savedOnly); document.getElementById('shop-products')?.scrollIntoView(); } : undefined}
      cartCount={cart.count} openCart={store ? openCart : undefined} showSignInLabel />
    <main id="shop-main" className="pb-14">
      <div className={`${containerClass} customer-store-topline`}>
        <button onClick={() => onStore(null)} className="customer-store-back"><ArrowLeft size={16} /> All stores</button>
        {stores.length > 0 && <select aria-label="Choose store" value={stores.some(item => item.storeSlug === storeSlug) ? storeSlug : ''}
          onChange={event => onStore(event.target.value)}
          className="customer-store-switch">
          <option value="" disabled>Choose store</option>
          {stores.map(item => <option key={item.storeSlug} value={item.storeSlug}>{item.name}</option>)}
        </select>}
      </div>
      {home.loading && <p className={containerClass} role="status">Loading store…</p>}
      {home.error && <div className={containerClass}><StoreMessage
        text={home.error.status === 404 ? 'This store is unavailable.' : home.error.message}
        retry={home.error.status === 404 ? undefined : home.reload} /></div>}
      {store && <>
        <section className={`${containerClass} customer-store-hero`}>
          <div className="customer-store-hero-copy"><span className="customer-store-eyebrow">WELCOME TO THE STORE</span><span className="customer-store-logo">
            <StoreImage key={store.iconUrl} src={store.iconUrl} alt={`Logo for ${store.name}`}
              className="size-full object-cover" fallback={<Store size={24} aria-hidden="true" />} />
          </span>
          <div><h1>{store.name}</h1><p>Fresh finds, picked for you.</p></div>
          <button className="customer-store-hero-cta" onClick={() => document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' })}>Shop all products <ArrowRight size={18} /></button></div>
          <StoreImage key={store.bannerUrl} src={store.bannerUrl} alt={`Cover image for ${store.name}`}
            className="customer-store-banner" />
        </section>
        {cart.message && !comboFeedback && <div role="status" className={`${containerClass} mt-4 rounded-xl bg-[#f5faf6] px-4 py-3 text-xs text-[#436858]`}>
          <p>{cart.message}</p>
          {cart.signInRequired && <button onClick={navigation.onLogin} className="mt-2 font-semibold underline">Sign in</button>}
          {cart.needsReload && !cart.signInRequired && !cart.pending && <button onClick={() => void cart.load()} className="mt-2 font-semibold underline">Reload cart</button>}
        </div>}
        <div className={containerClass}><CustomerFeaturedBanners storeSlug={storeSlug} products={featured} onProduct={onProduct} /></div>
        {combos.length > 0 && <section className="customer-store-combos" aria-labelledby="customer-store-combos-title" lang="en" data-module="BUNDLE"><div className={containerClass}>
          <div className="customer-reco-heading"><span>SHOP TOGETHER</span><h2 id="customer-store-combos-title">Recommended Bundles</h2></div>
          {comboFeedback && (cart.message || cart.pending) && <div role="status" className="customer-reco-feedback">
            {cart.pending ? <p>Adding bundle…</p> : <>
              <p>{cart.message}</p>
              {cart.components && <CustomerBundleResult components={cart.components} products={comboFeedback.products} />}
              {cart.components?.every(item => item.added === 0) && <p>No products were added.</p>}
              {cart.signInRequired && <button onClick={navigation.onLogin}>Sign in</button>}
              {cart.needsReload && !cart.signInRequired && <button onClick={() => void cart.load()}>Reload cart</button>}
            </>}
          </div>}
          <div className="customer-combo-list">{combos.map(placement => <CustomerComboCard key={placement.blockNo} storeSlug={storeSlug} placement={placement}
            signedIn={Boolean(navigation.user)} blocked={cart.blocked || home.loading} onAdd={addCombo} onOpen={onBundle} onProduct={onProduct} />)}</div>
        </div></section>}
        {([['EXPIRY', 'Expiry Priority'], ['SEASONAL', 'Seasonal Priority'], ['PROMOTION', 'Product Promotions']] as const).map(([key, label]) => {
          const products = new Map(home.data?.zones.find(zone => zone.name === key)?.placements
            .flatMap(placement => placement.products).map(product => [product.productId, product]));
          return products.size > 0 && <section className="storefront-catalog" key={key} aria-label={label}>
            <div className={containerClass}>
              <div className="customer-store-section-heading"><h2>{label}</h2></div>
              <div className="storefront-product-grid customer-product-grid">{[...products.values()].map(card)}</div>
            </div>
          </section>;
        })}
        {hasFullCatalog && home.data && <>
          <CustomerHighlights id="shop-highlights" sections={highlights} card={card} />
          <section id="shop-default-catalog" className="storefront-catalog">
            <div className={containerClass}>
              <div className="customer-store-section-heading"><div><span>SHOP BY CATEGORY</span><h2>Store catalogue</h2><p>Products grouped and ordered by the store catalogue.</p></div></div>
              <CustomerDefaultCatalog home={home.data} card={card} />
            </div>
          </section>
        </>}
        {categories.length > 0 && <nav className={`${containerClass} customer-store-category-rail`} aria-label="Shop by category">
          <span>Shop by category</span><div><button className={categoryId === undefined ? 'is-active' : ''} onClick={() => { setCategoryId(undefined); setPage(0); document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' }); }}>All products</button>
          {categories.map(([id, name]) => <button key={id} className={categoryId === id ? 'is-active' : ''} onClick={() => { setCategoryId(id); setPage(0); document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' }); }}>{name}</button>)}</div></nav>}
        <section id="shop-products" className="storefront-catalog">
          <div className={containerClass}>
            <div className="customer-store-section-heading"><div><span>EXPLORE THE SHELVES</span><h2>{savedOnly ? 'Saved products' : 'All products'}</h2><p>Browse everything from {store.name}.</p></div><strong>{products.data?.totalElements ?? 0} products</strong></div>
            <div className="customer-store-filters">
              <button aria-pressed={savedOnly} onClick={() => { setSavedOnly(!savedOnly); setPage(0); }} className={savedOnly ? 'is-active' : ''}>{savedOnly ? 'Show all products' : 'Saved products'}</button>
              {catalogCategories.error && <StoreMessage text="Could not load product categories." retry={catalogCategories.reload} />}
              {categories.length > 0 && <select aria-label="Product category" value={categoryId ?? ''}
                onChange={event => { setCategoryId(event.target.value ? Number(event.target.value) : undefined); setPage(0); }}
                className="customer-store-filter-select">
                <option value="">All categories</option>
                {categories.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>}
              <select aria-label="Sort products" value={sort}
                onChange={event => { setSort(event.target.value as typeof sort); setPage(0); }}
                className="customer-store-filter-select">
                <option value="name">Name A–Z</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option>
              </select>
              {search && <button onClick={() => { setQuery(''); setSearch(''); setPage(0); }} className="customer-store-clear">Clear search</button>}
            </div>
            {search && <p className="customer-store-search-note">Results for “{search}”</p>}
            {products.loading && <p role="status">Loading products…</p>}
            {products.error && <StoreMessage text={products.error.message} retry={products.reload} />}
            {products.data && !visible.length && <p role="status" className="flex items-center gap-2 rounded-xl bg-white p-6"><Package size={20} />No products found.</p>}
            <div className="storefront-product-grid customer-product-grid">{visible.map(card)}</div>
            {products.data && (page > 0 || products.data.totalElements > products.data.pageSize) &&
              <nav aria-label="Product pages" className="customer-store-pagination">
                <button onClick={() => setPage(page - 1)} disabled={page === 0}>Previous</button>
                <span>Page {page + 1} of {Math.ceil(products.data.totalElements / products.data.pageSize)}</span>
                <button onClick={() => setPage(page + 1)} disabled={(page + 1) * products.data.pageSize >= products.data.totalElements}
                  >Next</button>
              </nav>}
          </div>
        </section>
        {!hasFullCatalog && <CustomerHighlights id="shop-highlights" sections={highlights} card={card} />}
        <CustomerCartDialog dialogRef={dialog} storeName={store.name} state={cart} onLogin={navigation.onLogin} onFullCart={navigation.onCart} />
      </>}
    </main>
  </>;
}

export function StoreMessage({ text, retry }: { text: string; retry?: () => void }) {
  return <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e2ebe5] bg-white p-5">
    <p className="text-[#436858]">{text}</p>
    {retry && <button onClick={retry} className="font-semibold text-[#088178] underline">Try again</button>}
  </div>;
}
