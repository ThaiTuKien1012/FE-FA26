import { english, type Translate } from '../../i18n/translate';
import type { Placement, StoreHome, StoreProduct, StoreProductPage, StoreSummary } from './customer.types';
import { placementProducts } from './customerPlacements';

// The home reads one Store: its layout and its whole catalogue, 100 products per request.
// After the first page, three workers read the other pages.
export const CATALOGUE_CONCURRENCY = 3;
export const HOME_PRODUCTS_PER_STORE = 100;
/** What a home section shows before "View all". The layout itself is never cut. */
export const SECTION_LIMIT = 8;
export const COMBO_LIMIT = 4;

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
/** Home sections for the products a Store placed in its Expiry, Seasonal and Promotion zones. Empty ones are left out. */
const PRIORITY_SECTIONS = ['EXPIRY', 'SEASONAL', 'PROMOTION'] as const;
export function homePrioritySections(selected: StoreData | undefined, t: Translate = english) {
  if (!selected) return [];
  const { store, home } = selected;
  return PRIORITY_SECTIONS.map(type => ({ type, title: t(`row.${type}`), products: placementProducts(home, type)
    .map(({ product }): HomeProduct => ({ ...product, storeSlug: store.storeSlug, storeName: store.name })) }))
    .filter(section => section.products.length > 0);
}

export type StoreData = { store: StoreSummary; page?: StoreProductPage; home?: StoreHome };

/** One Store while it loads. A part that is not pending and is missing could not be read. */
export type StoreLoad = Omit<StoreData, 'store'> & {
  homePending: boolean;
  /** `page` then holds the first products only, in the final order and without a hole. */
  cataloguePending: boolean;
  /** The server no longer shows this Store. */
  closed: boolean;
};

type StoreApi = {
  home: (slug: string, signal?: AbortSignal) => Promise<StoreHome>;
  products: (slug: string, filters: { page?: number; pageSize?: number; sortBy?: 'name' | 'sellingPrice' }, signal?: AbortSignal) => Promise<StoreProductPage>;
};

async function readCatalogue(api: StoreApi, slug: string, signal: AbortSignal, onPart: (page: StoreProductPage) => void): Promise<StoreProductPage> {
  const request = new AbortController();
  const stop = () => request.abort();
  signal.addEventListener('abort', stop);
  const read = (page: number) => api.products(slug, { page, pageSize: HOME_PRODUCTS_PER_STORE, sortBy: 'name' }, request.signal);
  try {
    const first = await read(0);
    const count = first.items.length ? Math.ceil(first.totalElements / first.pageSize) : 1;
    const pages: (StoreProduct[] | undefined)[] = [first.items];
    const joined = (): StoreProductPage => {
      const gap = pages.findIndex(page => !page);
      // A product that moved while the pages were read must not appear twice.
      const items = [...new Map((gap < 0 ? pages : pages.slice(0, gap)).flatMap(page => page ?? []).map(item => [item.productId, item])).values()];
      return { ...first, items, page: 0, pageSize: items.length };
    };
    if (count > 1) {
      pages.length = count;
      pages.fill(undefined, 1);
      onPart(joined());
    }
    let next = 1;
    await Promise.all(Array.from({ length: Math.min(CATALOGUE_CONCURRENCY, count - 1) }, async () => {
      while (next < count && !request.signal.aborted) {
        const page = next++;
        pages[page] = (await read(page)).items;
        onPart(joined());
      }
    }));
    return joined();
  } finally {
    // One failed page ends the whole read, so the others need not finish.
    stop();
    signal.removeEventListener('abort', stop);
  }
}

/** Reads the layout and the catalogue of one Store side by side and publishes each part as soon as it is there. */
export async function loadStoreData(api: StoreApi, slug: string, signal: AbortSignal, publish: (part: StoreLoad) => void): Promise<StoreLoad> {
  let state: StoreLoad = { homePending: true, cataloguePending: true, closed: false };
  const update = (part: Partial<StoreLoad>) => {
    if (signal.aborted) return;
    state = { ...state, ...part };
    publish(state);
  };
  await Promise.all([
    api.home(slug, signal).then(home => update({ home, homePending: false }),
      error => update({ homePending: false, closed: (error as { status?: unknown } | null)?.status === 404 })),
    readCatalogue(api, slug, signal, page => update({ page })).then(page => update({ page, cataloguePending: false }),
      () => update({ page: undefined, cataloguePending: false })),
  ]);
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  return state;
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

/**
 * While catalogue pages are still coming, the first page of the list is already right in the usual order:
 * products in stock come first, in the order of the server. Any other order needs the whole catalogue.
 */
export function firstPageIsFinal(loaded: Pick<StoreProduct, 'availability'>[], filter: Pick<HomeFilter, 'sort'>, pageSize: number): boolean {
  return (filter.sort ?? 'default') === 'default' && loaded.filter(product => product.availability === 'AVAILABLE').length >= pageSize;
}

/** Page numbers around the current one, with the first and the last. null stands for the pages left out. */
export function pageItems(page: number, total: number): (number | null)[] {
  const from = Math.min(page - 1, total - 2), to = Math.max(page + 1, 3);
  const items: (number | null)[] = [];
  let previous = 0;
  for (let number = 1; number <= total; number++) {
    if (number !== 1 && number !== total && (number < from || number > to)) continue;
    // One missing page takes the same place as the dots, so its number is shown.
    if (number - previous === 2) items.push(number - 1);
    else if (number - previous > 2) items.push(null);
    items.push(number);
    previous = number;
  }
  return items;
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
