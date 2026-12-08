import { useCallback, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Package, Store } from 'lucide-react';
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
import { CustomerHomeBundles } from './CustomerHomeBundles';
import { featuredBannerProducts, storeCombos } from '../customerRecommendationPlacements';
import { placementInteractionSource, recordCustomerInteraction, type InteractionSource, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerPath } from '../customerRoutes';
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
  onCartForStore?: (storeSlug: string | null) => void;
}

interface Props extends CustomerNavigation {
  storeSlug: string | null;
  bundleNo?: number | null;
  interactionSource?: InteractionSource;
  onBundle: OpenCustomerBundle;
  onProduct: OpenCustomerProduct;
}

export function CustomerStorefrontView(props: Props) {
  const stores = useCustomerResource(customerApi.stores);
  if (props.storeSlug && props.bundleNo) return <CustomerComboDetailView key={`${props.storeSlug}/${props.bundleNo}`} {...props} storeSlug={props.storeSlug} blockNo={props.bundleNo} />;
  return <div className="customer-shopping customer-storefront" lang="en">
    <a className="absolute -top-25 left-4 z-100 bg-white p-3 focus:top-2" href="#shop-main">Skip to main content</a>
    {props.storeSlug ? <SelectedStore key={props.storeSlug} {...props} storeSlug={props.storeSlug} stores={stores.data ?? []} /> : <>
      <CustomerHeader query="" savedCount={0} savedOnly={false} cartCount={null} openCart={props.onCart} showSignInLabel english {...props} />
      <main id="shop-main" className={`${containerClass} py-9`}>
        <SectionHeading id="shop-stores-title" title="Explore stores" />
        {stores.loading && <p role="status">Đang tải cửa hàng…</p>}
        {stores.error && <StoreMessage text={stores.error.message} retry={stores.reload} />}
        {stores.data?.length === 0 && <p role="status">Chưa có cửa hàng đang hoạt động.</p>}
        <div className="storefront-store-grid grid grid-cols-4 gap-3 max-[800px]:grid-cols-2 max-[580px]:gap-2">
          {stores.data?.map(store => <button key={store.storeSlug} onClick={() => props.onStore(store.storeSlug)}
            className="storefront-store-card flex min-w-0 flex-col gap-3 rounded-xl border border-[#e8edeb] bg-white p-3 text-left hover:border-[#b5d7c7] hover:bg-[#f7fbf8]">
            <span className="flex w-full items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#edf7f1] text-[#088178]">
                <StoreImage key={store.iconUrl} src={store.iconUrl} alt={`Biểu tượng ${store.name}`}
                  className="size-full object-cover" fallback={<Store size={21} aria-hidden="true" />} />
              </span>
              <span className="min-w-0 break-words font-semibold">{store.name}</span><ChevronRight className="ml-auto shrink-0 text-[#088178]" size={16} />
            </span>
            <StoreImage key={store.bannerUrl} src={store.bannerUrl} alt={`Ảnh bìa ${store.name}`}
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
  const store = home.data?.store;
  const openCart = () => {
    if (!navigation.user) (navigation.onCart ?? navigation.onLogin)();
    else { void cart.load(); dialog.current?.showModal(); }
  };
  const add = (product: StoreProduct) => {
    if (product.availability !== 'AVAILABLE') return;
    if (!navigation.user) navigation.onLogin();
    else void cart.mutate({ kind: 'add', productId: product.productId, quantity: 1 });
  };
  const savedKey = (id: number) => `${storeSlug}/${id}`;
  const card = (product: StoreProduct) => <ProductCard key={product.productId} product={product}
    saved={saved.includes(savedKey(product.productId))} onSave={() => toggle(savedKey(product.productId))}
    quantity={cart.cart?.items.find(line => line.productId === product.productId)?.quantity ?? 0}
    onOpen={() => onProduct(product.productId)} onAdd={() => add(product)} blocked={cart.blocked || home.loading || products.loading} english />;
  const hotCard = (product: StoreProduct, placement?: Placement) => <ProductCard product={product} productHref={customerPath(storeSlug, String(product.productId))}
    saved={saved.includes(savedKey(product.productId))} onSave={() => toggle(savedKey(product.productId))}
    quantity={cart.cart?.items.find(line => line.productId === product.productId)?.quantity ?? 0}
    onOpen={() => {
      const source = placementInteractionSource(storeSlug, placement, product.productId);
      recordCustomerInteraction(navigation.user, 'CLICK', source);
      onProduct(product.productId, source);
    }} onAdd={() => {
      recordCustomerInteraction(navigation.user, 'ADD_TO_CART_CLICK', placementInteractionSource(storeSlug, placement, product.productId));
      add(product);
    }} blocked={cart.blocked || home.loading || products.loading}
    iconOnlyAdd english />;
  const categoryOptions = new Map(home.data?.catalog.flatMap(group => group.categoryId === null ? [] : [[group.categoryId, group.name]]));
  catalogCategories.data?.forEach((name, id) => categoryOptions.set(id, name));
  for (const item of products.data?.items ?? []) if (item.category) categoryOptions.set(item.category.categoryId, item.category.name);
  const visible = products.data?.items.filter(item => !savedOnly || saved.includes(savedKey(item.productId))) ?? [];
  const categories = [...categoryOptions];
  const selectCategory = (id?: number) => { setCategoryId(id); setPage(0); window.setTimeout(() => document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' }), 0); };
  const highlights = highlightSections(home.data);
  const bundles = storeCombos(home.data);
  const featured = featuredBannerProducts(home.data);
  const featuredHome = home.data && { ...home.data, zones: [{ name: 'BANNER' as const, placements: [...new Set(featured.map(item => item.placement))].map(placement => ({ ...placement, products: featured.filter(item => item.placement === placement).map(item => item.product) })) }] };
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
      cartCount={cart.count} openCart={store ? openCart : undefined} english showSignInLabel />
    {store && <nav className="customer-store-primary-nav" aria-label="Store navigation"><div className={containerClass}>
      <button type="button" onClick={navigation.onHome}>Home</button>
      <details className="customer-store-category-menu"><summary>Categories <ChevronDown size={15} aria-hidden="true" /></summary>
        <div className="customer-store-category-options">
          <button type="button" aria-current={categoryId === undefined ? 'true' : undefined} onClick={event => { selectCategory(); event.currentTarget.closest('details')?.removeAttribute('open'); }}>All products</button>
          {categories.map(([id, name]) => <button type="button" key={id} aria-current={categoryId === id ? 'true' : undefined} onClick={event => { selectCategory(id); event.currentTarget.closest('details')?.removeAttribute('open'); }}>{name}</button>)}
        </div>
      </details>
      {featuredHome?.zones.some(zone => zone.placements.length > 0) && <button type="button" onClick={() => document.getElementById('shop-featured')?.scrollIntoView({ behavior: 'smooth' })}>Featured</button>}
      <button type="button" onClick={() => document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' })}>All products</button>
    </div></nav>}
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
        text={home.error.status === 404 ? 'Cửa hàng không tồn tại hoặc đang ngừng hoạt động.' : home.error.message}
        retry={home.error.status === 404 ? undefined : home.reload} /></div>}
      {store && <>
        <section className={`${containerClass} customer-store-hero`}>
          <div className="customer-store-hero-copy"><span className="customer-store-eyebrow">WELCOME TO THE STORE</span><span className="customer-store-logo">
            <StoreImage key={store.iconUrl} src={store.iconUrl} alt={`Biểu tượng ${store.name}`}
              className="size-full object-cover" fallback={<Store size={24} aria-hidden="true" />} />
          </span>
          <div><h1>{store.name}</h1><p>Fresh finds, picked for you.</p></div>
          <button className="customer-store-hero-cta" onClick={() => document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth' })}>Shop all products <ArrowRight size={18} /></button></div>
          <StoreImage key={store.bannerUrl} src={store.bannerUrl} alt={`Ảnh bìa ${store.name}`}
            className="customer-store-banner" />
        </section>
        {cart.message && <div role="status" className={`${containerClass} mt-4 rounded-xl bg-[#f5faf6] px-4 py-3 text-xs text-[#436858]`}>
          <p>{cart.message}</p>
          {cart.components && <ul className="mt-2 space-y-1">
            {cart.components.map(item => <li key={item.productId}>
              Product #{item.productId} · Added {item.added}/{item.requested}
            </li>)}
          </ul>}
          {cart.signInRequired && <button onClick={navigation.onLogin} className="mt-2 font-semibold underline">Đăng nhập</button>}
          {cart.needsReload && !cart.signInRequired && !cart.pending && <button onClick={() => void cart.load()} className="mt-2 font-semibold underline">Tải lại giỏ hàng</button>}
        </div>}
        {featuredHome && featuredHome.zones.some(zone => zone.placements.length) && <section data-module="BANNER" id="shop-featured" className={`${containerClass} customer-store-layout`}>
          <div className="customer-store-section-heading"><div><span>HANDPICKED FOR YOU</span><h2>Featured products</h2></div></div>
          <CustomerRecommendations user={navigation.user} home={featuredHome} card={card} spotlightCard={hotCard} onProduct={onProduct} blocked={cart.blocked || home.loading} english />
        </section>}
        {bundles.length > 0 && home.data && <section className="customer-store-combos" data-module="BUNDLE"><div className={containerClass}>
          <div className="customer-store-section-heading"><div><span>MADE TO GO TOGETHER</span><h2>Shop together</h2><p>Good things come in pairs. Find your next favorite combo.</p></div></div>
          <CustomerHomeBundles storeCart={cart} user={navigation.user} loading={home.loading} onLogin={navigation.onLogin} onReload={home.reload} bundles={[{ store, home: home.data }]} onBundle={(_, blockNo, source) => onBundle(blockNo, source)} onProduct={(_, id, source) => onProduct(id, source)} />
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
              <CustomerDefaultCatalog home={home.data} card={card} english />
            </div>
          </section>
        </>}
        <section id="shop-products" className="storefront-catalog">
          <div className={containerClass}>
            <div className="customer-store-section-heading"><div><span>EXPLORE THE SHELVES</span><h2>{savedOnly ? 'Saved products' : 'All products'}</h2><p>Browse everything from {store.name}.</p></div><strong>{products.data?.totalElements ?? 0} products</strong></div>
            <div className="customer-store-filters">
              <button aria-pressed={savedOnly} onClick={() => { setSavedOnly(!savedOnly); setPage(0); }} className={savedOnly ? 'is-active' : ''}>{savedOnly ? 'Show all products' : 'Saved products'}</button>
              {catalogCategories.error && <StoreMessage text="Chưa tải được danh mục sản phẩm." retry={catalogCategories.reload} />}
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
        <CustomerCartDialog user={navigation.user} dialogRef={dialog} storeName={store.name} state={cart} onLogin={navigation.onLogin} onFullCart={navigation.onCart} onNavigateCart={navigation.onCartForStore} english />
      </>}
    </main>
  </>;
}

export function StoreMessage({ text, retry }: { text: string; retry?: () => void }) {
  return <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e2ebe5] bg-white p-5">
    <p className="text-[#436858]">{text}</p>
    {retry && <button onClick={retry} className="font-semibold text-[#088178] underline">Thử lại</button>}
  </div>;
}
