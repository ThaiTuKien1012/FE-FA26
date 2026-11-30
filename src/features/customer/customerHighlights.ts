import type { HighlightKey, StoreHome, StoreProduct } from './customer.types';

/** Cold-start sections in display order. The order of the response is ignored. */
export const HIGHLIGHT_ORDER: readonly HighlightKey[] = ['PUSH_PRIORITY', 'SEASONAL', 'NEW_ARRIVALS'];
export const HIGHLIGHT_TITLES: Record<HighlightKey, string> = {
  PUSH_PRIORITY: 'Ưu tiên bán hôm nay',
  SEASONAL: 'Theo mùa',
  NEW_ARRIVALS: 'Sản phẩm mới',
};
/** Titles for the English customer pages (the Store page and the home are English since the F10-F11 integration). */
export const HIGHLIGHT_TITLES_EN: Record<HighlightKey, string> = {
  PUSH_PRIORITY: 'Priority to sell today',
  SEASONAL: 'In season',
  NEW_ARRIVALS: 'New arrivals',
};
export const HIGHLIGHT_LIMIT = 8;

export type HighlightSection = { key: HighlightKey; title: string; products: StoreProduct[] };
export type HomeHighlightProduct = StoreProduct & { storeSlug: string; storeName: string };
export type HomeHighlightSection = { key: HighlightKey; title: string; products: HomeHighlightProduct[] };

/**
 * The cold-start sections of one Store. Only the default catalogue has them (an active campaign never does); a missing or
 * malformed field is no sections. A product is shown only in the first section it belongs to (display order), empty sections
 * are dropped and each section keeps at most eight products.
 */
export function highlightSections(home: StoreHome | undefined): HighlightSection[] {
  if (!home || home.fallbackType !== 'DEFAULT_CATALOG' || !Array.isArray(home.highlights)) return [];
  const byKey = new Map<string, StoreProduct[]>();
  for (const item of home.highlights) {
    if (item && typeof item === 'object' && Array.isArray(item.products) && !byKey.has(item.key)) byKey.set(item.key, item.products);
  }
  const seen = new Set<number>();
  const sections: HighlightSection[] = [];
  for (const key of HIGHLIGHT_ORDER) {
    const products: StoreProduct[] = [];
    for (const product of byKey.get(key) ?? []) {
      if (seen.has(product.productId)) continue;
      seen.add(product.productId);
      products.push(product);
    }
    if (products.length) sections.push({ key, title: HIGHLIGHT_TITLES[key], products: products.slice(0, HIGHLIGHT_LIMIT) });
  }
  return sections;
}

/** The same sections for the customer home: every Store's sections merged per key, interleaved by Store, at most eight each. */
export function homeHighlightSections(storefronts: { store: { storeSlug: string; name: string }; home?: StoreHome }[]): HomeHighlightSection[] {
  const perStore = storefronts.map(({ store, home }) => highlightSections(home).map(section => ({
    ...section, products: section.products.map(product => ({ ...product, storeSlug: store.storeSlug, storeName: store.name })),
  })));
  const sections: HomeHighlightSection[] = [];
  for (const key of HIGHLIGHT_ORDER) {
    const lists = perStore.map(list => list.find(section => section.key === key)?.products ?? []);
    const products: HomeHighlightProduct[] = [];
    for (let index = 0; products.length < HIGHLIGHT_LIMIT; index++) {
      let added = false;
      for (const list of lists) if (index < list.length && products.length < HIGHLIGHT_LIMIT) { products.push(list[index]); added = true; }
      if (!added) break;
    }
    if (products.length) sections.push({ key, title: HIGHLIGHT_TITLES[key], products });
  }
  return sections;
}
