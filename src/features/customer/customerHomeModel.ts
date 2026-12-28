import type { Placement, StoreHome, StoreProduct, StoreProductPage, StoreSummary } from './customer.types';
import { placementProducts } from './customerPlacements';
import { BANNER_ART, WELCOME_BANNER, type BannerArt } from './data/customerBanners';

// Catalogue requests are paginated; selected campaign layouts are read for EVERY public Store.
// Three workers keep the number of simultaneous requests bounded without truncating layouts.
export const HOME_LOAD_CONCURRENCY = 3;
export const HOME_PRODUCTS_PER_STORE = 100;
export const HOME_BANNER_STORES = 4;

export type HomeProduct = StoreProduct & { storeSlug: string; storeName: string };
export type HomeStore = StoreSummary & { productCount: number | null };
export type HomeModel = {
  stores: HomeStore[];
  products: HomeProduct[];
  storefronts: StoreData[];
  featured: (HomeProduct & { placement: Placement })[];
  /** Stores whose products were requested. */
  sampledStores: number;
  /** Sampled Stores for which the products or the homepage request failed. */
  failedStores: number;
  /** True when a sampled Store has more products than the home page shows. */
  truncated: boolean;
};
/** Home sections for the products a Store placed in its Expiry, Seasonal, Stock and Promotion zones. Empty ones are left out. */
const PRIORITY_SECTIONS = [
  { type: 'EXPIRY', title: 'Enjoy soon' },
  { type: 'SEASONAL', title: 'In season' },
  { type: 'STOCK', title: 'Store picks' },
  { type: 'PROMOTION', title: 'Product Promotions' },
] as const;
export function homePrioritySections(selected: StoreData | undefined) {
  if (!selected) return [];
  const { store, home } = selected;
  return PRIORITY_SECTIONS.map(section => ({ ...section, products: placementProducts(home, section.type)
    .map(({ product }): HomeProduct => ({ ...product, storeSlug: store.storeSlug, storeName: store.name })) }))
    .filter(section => section.products.length > 0);
}

export type StoreData = { store: StoreSummary; page?: StoreProductPage; home?: StoreHome };

type HomeApi = {
  stores: (signal?: AbortSignal) => Promise<StoreSummary[]>;
  home: (slug: string, signal?: AbortSignal) => Promise<StoreHome>;
  products: (slug: string, filters: { page?: number; pageSize?: number; sortBy?: 'name' | 'sellingPrice' }, signal?: AbortSignal) => Promise<StoreProductPage>;
};

async function readCatalogue(api: HomeApi, slug: string, signal?: AbortSignal): Promise<StoreProductPage> {
  const items: StoreProduct[] = [];
  for (let page = 0; ; page++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const result = await api.products(slug, { page, pageSize: HOME_PRODUCTS_PER_STORE, sortBy: 'name' }, signal);
    items.push(...result.items);
    if ((page + 1) * result.pageSize >= result.totalElements || result.items.length === 0) return { ...result, items, page: 0, pageSize: items.length };
  }
}

/** Reads all public Store layouts, preserving Store and server placement order. */
export async function loadCustomerHome(api: HomeApi, signal?: AbortSignal): Promise<HomeModel> {
  const stores = await api.stores(signal);
  const results: StoreData[] = new Array(stores.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(HOME_LOAD_CONCURRENCY, stores.length) }, async () => {
    while (next < stores.length) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const index = next++;
      const store = stores[index];
      const [page, home] = await Promise.allSettled([
        readCatalogue(api, store.storeSlug, signal),
        api.home(store.storeSlug, signal),
      ]);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      results[index] = { store, page: page.status === 'fulfilled' ? page.value : undefined,
        home: home.status === 'fulfilled' ? home.value : undefined };
    }
  }));
  return buildHomeModel(stores, results);
}

function interleave<T>(lists: T[][]): T[] {
  const result: T[] = [];
  for (let index = 0; ; index++) {
    let added = false;
    for (const list of lists) if (index < list.length) { result.push(list[index]); added = true; }
    if (!added) return result;
  }
}

export function buildHomeModel(stores: StoreSummary[], results: StoreData[]): HomeModel {
  const counts = new Map(results.flatMap(item => item.page ? [[item.store.storeSlug, item.page.totalElements] as const] : []));
  return {
    storefronts: results,
    stores: stores.map(store => ({ ...store, productCount: counts.get(store.storeSlug) ?? null })),
    products: interleave(results.map(item => (item.page?.items ?? []).map(product => ({
      ...product, storeSlug: item.store.storeSlug, storeName: item.store.name })))),
    featured: results.flatMap(({ store, home }) => placementProducts(home, 'BANNER').map(({ product, placement }) => ({
      ...product, placement, storeSlug: store.storeSlug, storeName: store.name,
    }))),
    sampledStores: results.length,
    failedStores: results.filter(item => !item.page || !item.home).length,
    truncated: results.some(item => item.page !== undefined && item.page.totalElements > item.page.items.length),
  };
}

export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export function matchingProductNames<T extends Pick<StoreProduct, 'name'>>(products: readonly T[], query: string, limit = 6): T[] {
  const normalized = normalizeSearch(query);
  if (!normalized) return [];
  return products.filter(product => normalizeSearch(product.name).includes(normalized))
    .sort((left, right) => Number(!normalizeSearch(left.name).startsWith(normalized)) - Number(!normalizeSearch(right.name).startsWith(normalized))
      || left.name.localeCompare(right.name, 'vi'))
    .slice(0, limit);
}

export type HomeFilter = { query: string; category: string | null; storeSlug: string | null;
  priceRange?: 'all' | 'under50' | '50to100' | '100to200' | 'over200';
  inStockOnly?: boolean; sort?: 'default' | 'priceAsc' | 'priceDesc' | 'name';
};

export function filterHomeProducts(products: HomeProduct[], filter: HomeFilter): HomeProduct[] {
  const query = normalizeSearch(filter.query);
  const bounds = { all: [0, Infinity], under50: [0, 50000], '50to100': [50000, 100000], '100to200': [100000, 200000], over200: [200000, Infinity] };
  const [min, max] = bounds[filter.priceRange ?? 'all'];
  return products.filter(product =>
    (filter.category === null || product.category?.name === filter.category)
    && (filter.storeSlug === null || product.storeSlug === filter.storeSlug)
    && (!filter.inStockOnly || product.availability === 'AVAILABLE')
    && product.sellingPrice >= min && product.sellingPrice < max
    && (!query || normalizeSearch(`${product.name} ${product.description ?? ''} ${product.category?.name ?? ''} ${product.storeName}`).includes(query)))
    .sort((a, b) => filter.sort === 'priceAsc' ? a.sellingPrice - b.sellingPrice : filter.sort === 'priceDesc' ? b.sellingPrice - a.sellingPrice : filter.sort === 'name' ? a.name.localeCompare(b.name, 'en') : Number(a.availability !== 'AVAILABLE') - Number(b.availability !== 'AVAILABLE'));
}

export type HomeCategory = { name: string; storeCount: number; imageUrl: string | null };

/** Categories of the products on the page. The same name in two Stores is one category. */
export function homeCategories(products: HomeProduct[]): HomeCategory[] {
  const byName = new Map<string, { stores: Set<string>; imageUrl: string | null }>();
  for (const product of products) {
    if (!product.category) continue;
    const entry = byName.get(product.category.name) ?? { stores: new Set<string>(), imageUrl: null };
    entry.stores.add(product.storeSlug);
    entry.imageUrl ??= product.imageUrl;
    byName.set(product.category.name, entry);
  }
  return [...byName].map(([name, entry]) => ({ name, storeCount: entry.stores.size, imageUrl: entry.imageUrl }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

/** Up to `limit` products with an image, each from a different category, for the promo tiles. */
export function promoProducts(products: HomeProduct[], limit = 2): HomeProduct[] {
  const seen = new Set<string>();
  const result: HomeProduct[] = [];
  for (const product of products) {
    const category = product.category?.name;
    if (!product.imageUrl || !category || seen.has(category)) continue;
    seen.add(category);
    result.push(product);
    if (result.length === limit) break;
  }
  return result;
}

export type BannerSlide =
  | { id: string; kind: 'welcome'; label: string }
  | { id: string; kind: 'store'; label: string; storeSlug: string; storeName: string; iconUrl: string | null; bannerUrl: string | null; art: BannerArt };

/** The decorative welcome slide first, then one slide per Store (their own banner, or decorative art when it has none). */
export function buildBannerSlides(stores: StoreSummary[]): BannerSlide[] {
  return [
    { id: WELCOME_BANNER.id, kind: 'welcome', label: WELCOME_BANNER.label },
    ...stores.slice(0, HOME_BANNER_STORES).map((store, index): BannerSlide => ({
      id: `store-${store.storeSlug}`, kind: 'store', label: store.name, storeSlug: store.storeSlug, storeName: store.name,
      iconUrl: store.iconUrl, bannerUrl: store.bannerUrl, art: BANNER_ART[index % BANNER_ART.length],
    })),
  ];
}
