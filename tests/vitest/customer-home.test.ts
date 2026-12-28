import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  buildBannerSlides, buildHomeModel, filterHomeProducts, HOME_BANNER_STORES, HOME_PRODUCTS_PER_STORE, HOME_LOAD_CONCURRENCY,
  homeCategories, loadCustomerHome, matchingProductNames, normalizeSearch, promoProducts, type HomeProduct,
} from '../../src/features/customer/customerHomeModel';
import { BANNER_ART, defaultStoreImage } from '../../src/features/customer/data/customerBanners';
import { formatCustomerMoney } from '../../src/features/customer/customerMoney';
import type { Placement, StoreHome, StoreProduct, StoreProductPage, StoreSummary } from '../../src/features/customer/customer.types';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE, STOREFRONT_WITH_IMAGES, storefrontFixture } from '../storefront.fixtures';

const store = (slug: string, overrides: Partial<StoreSummary> = {}): StoreSummary =>
  ({ storeSlug: slug, name: `Store ${slug}`, iconUrl: null, bannerUrl: null, ...overrides });
const product = (productId: number, overrides: Partial<StoreProduct> = {}): StoreProduct =>
  ({ ...STOREFRONT_PRODUCT, productId, name: `Product ${productId}`, ...overrides } as StoreProduct);
const page = (items: StoreProduct[], totalElements = items.length): StoreProductPage => ({ items, page: 0, pageSize: 12, totalElements });
const bundle = (blockNo: number, products: StoreProduct[], bundleKey: string | null = `key-${blockNo}`): Placement =>
  ({ type: 'BUNDLE', blockNo, startPosition: 1, products, bundleKey: bundleKey ?? undefined });
const homeOf = (s: StoreSummary, placements: Placement[] = []): StoreHome => ({
  store: s, campaignName: null, fallbackType: placements.length ? null : 'DEFAULT_CATALOG',
  zones: placements.length ? [{ name: 'BUNDLE', placements }] : [], catalog: [],
});

describe('customer home data model', () => {
  it('interleaves the products of each Store and tags them with the Store', () => {
    const a = store('a'); const b = store('b');
    const model = buildHomeModel([a, b], [
      { store: a, page: page([product(1), product(2), product(3)]), home: homeOf(a) },
      { store: b, page: page([product(11), product(12)]), home: homeOf(b) },
    ]);
    expect(model.products.map(item => `${item.storeSlug}:${item.productId}`)).toEqual(['a:1', 'b:11', 'a:2', 'b:12', 'a:3']);
    expect(model.products[1]).toMatchObject({ storeName: 'Store b', name: 'Product 11' });
    expect(model.failedStores).toBe(0);
    expect(model.truncated).toBe(false);
  });

  it('takes the Store product count from the API total, only for Stores that were read', () => {
    const a = store('a'); const b = store('b'); const c = store('c');
    const model = buildHomeModel([a, b, c], [
      { store: a, page: page([product(1)], 40), home: homeOf(a) },
      { store: b, home: homeOf(b) },
    ]);
    expect(model.stores.map(item => [item.storeSlug, item.productCount])).toEqual([['a', 40], ['b', null], ['c', null]]);
    expect(model.truncated).toBe(true);
    expect(model.failedStores).toBe(1);
    expect(model.sampledStores).toBe(2);
  });

  it('retains grouped layouts even when a bundle is empty or has no action key', () => {
    const a = store('a'); const b = store('b');
    const cross: Placement = { type: 'CROSS_SELL', blockNo: 3, startPosition: 1, products: [product(9)] };
    const model = buildHomeModel([a, b], [
      { store: a, page: page([]), home: homeOf(a, [bundle(1, [product(1), product(2)]), bundle(2, []), bundle(4, [product(5)], null), cross]) },
      { store: b, page: page([]), home: homeOf(b, [bundle(1, [product(7)])]) },
    ]);
    expect(model.storefronts[0].home?.zones[0].placements.map(p => [p.blockNo, p.products.map(p => p.productId)])).toEqual([
      [1, [1, 2]], [2, []], [4, [5]], [3, [9]],
    ]);
  });

  it('never invents data: no Stores gives no products, bundles or banner slides but the welcome one', () => {
    const model = buildHomeModel([], []);
    expect(model).toMatchObject({ stores: [], products: [], storefronts: [], sampledStores: 0, failedStores: 0 });
    expect(buildBannerSlides([]).map(slide => slide.kind)).toEqual(['welcome']);
  });

  it('reads every Store beyond the former six-Store cutoff and survives one failing catalogue', async () => {
    const stores = Array.from({ length: 8 }, (_, index) => store(`s${index}`));
    const api = {
      stores: vi.fn(async () => stores),
      products: vi.fn(async (slug: string) => {
        if (slug === 's1') throw new Error('boom');
        return page([product(Number(slug.slice(1)) + 1)]);
      }),
      home: vi.fn(async (slug: string) => homeOf(stores.find(item => item.storeSlug === slug)!)),
    };
    const model = await loadCustomerHome(api);
    expect(api.products).toHaveBeenCalledTimes(8);
    expect(api.home).toHaveBeenCalledTimes(8);
    expect(api.products).toHaveBeenCalledWith('s0', { page: 0, pageSize: HOME_PRODUCTS_PER_STORE, sortBy: 'name' }, undefined);
    expect(model.stores).toHaveLength(8);
    expect(model.sampledStores).toBe(8);
    expect(model.storefronts[7].store.storeSlug).toBe('s7');
    expect(model.failedStores).toBe(1);
    expect(model.products.map(item => item.storeSlug)).not.toContain('s1');
  });

  it('reads later catalogue pages so search and saved filters include products beyond the first page', async () => {
    const a = store('a');
    const products = vi.fn(async (_slug: string, query: { page?: number }) => ({ items: query.page === 0 ? Array.from({ length: 100 }, (_, i) => product(i + 1)) : [product(101)], page: query.page!, pageSize: 100, totalElements: 101 }));
    const model = await loadCustomerHome({ stores: async () => [a], home: async () => homeOf(a), products });
    expect(products).toHaveBeenCalledTimes(2);
    expect(model.products).toHaveLength(101);
    expect(model.products[100].productId).toBe(101);
    expect(model.truncated).toBe(false);
  });

  it('bounds concurrent Store requests while retaining API order even when responses finish out of order', async () => {
    const stores = Array.from({ length: 9 }, (_, i) => store(`s${i}`));
    let current = 0; let peak = 0;
    const read = async (slug: string) => { current++; peak = Math.max(current, peak); await new Promise(resolve => setTimeout(resolve, slug === 's0' ? 8 : 1)); current--; return homeOf(stores.find(s => s.storeSlug === slug)!); };
    const model = await loadCustomerHome({ stores: async () => stores, products: async () => page([]), home: read });
    expect(peak).toBeLessThanOrEqual(HOME_LOAD_CONCURRENCY);
    expect(model.storefronts.map(s => s.store.storeSlug)).toEqual(stores.map(s => s.storeSlug));
  });

  it('keeps every zone, placement and product in API order, including empty bundles and more than four blocks', () => {
    const a = store('a');
    const home: StoreHome = { ...homeOf(a), fallbackType: null, zones: [
      { name: 'FBT', placements: [{ type: 'FBT', blockNo: 9, startPosition: 3, products: [product(8), product(4)] }] },
      { name: 'BANNER', placements: [{ type: 'BANNER', blockNo: 1, startPosition: 1, products: [product(20)] }] },
      { name: 'CROSS_SELL', placements: [{ type: 'CROSS_SELL', blockNo: 2, startPosition: 5, products: [product(2)] }] },
      { name: 'BUNDLE', placements: Array.from({ length: 6 }, (_, i) => bundle(i + 1, i === 4 ? [] : [product(i + 30)])) },
    ] };
    const model = buildHomeModel([a], [{ store: a, home, page: page([]) }]);
    expect(model.storefronts[0].home).toEqual(home);
    expect(model.storefronts[0].home?.zones[3].placements).toHaveLength(6);
  });

  it('fails as a whole only when the Store list itself fails', async () => {
    const api = { stores: vi.fn(async () => { throw new Error('down'); }), home: vi.fn(), products: vi.fn() };
    await expect(loadCustomerHome(api)).rejects.toThrow('down');
    expect(api.products).not.toHaveBeenCalled();
  });

  it('maps the shared storefront fixture to one Store, one product and no bundle', async () => {
    const request = async (path: string) => Response.json(storefrontFixture(new URL(path, 'http://localhost').pathname, 'GET', STOREFRONT_WITH_IMAGES)?.body);
    const { createCustomerApi } = await import('../../src/features/customer/customer.api');
    const model = await loadCustomerHome(createCustomerApi(request, request));
    expect(model.stores).toEqual([{ ...STOREFRONT_WITH_IMAGES, iconUrl: STOREFRONT_WITH_IMAGES.iconUrl, productCount: 1 }]);
    expect(model.products).toHaveLength(1);
    expect(model.products[0]).toMatchObject({ productId: STOREFRONT_PRODUCT.productId, storeSlug: STOREFRONT_STORE.storeSlug, sellingPrice: 32000.5 });
    expect(model.storefronts[0].home?.zones).toEqual([]);
  });
});

describe('customer home filters and categories', () => {
  const tagged = (id: number, slug: string, name: string, category: string | null, imageUrl: string | null = null, extra: Partial<StoreProduct> = {}): HomeProduct =>
    ({ ...product(id, { name, imageUrl, category: category ? { categoryId: id, name: category } : null, ...extra }), storeSlug: slug, storeName: `Store ${slug}` });
  const items = [
    tagged(1, 'a', 'Sữa tươi nguyên kem', 'Sữa & trứng', '/m.png'),
    tagged(2, 'a', 'Đường trắng', 'Đồ khô'),
    tagged(3, 'b', 'Sữa chua dâu', 'Sữa & trứng', '/y.png'),
    tagged(4, 'b', 'Gạo thơm', null, '/g.png', { description: 'Hạt dài, dẻo' }),
  ];
  const none = { query: '', category: null, storeSlug: null };

  it('ignores case and Vietnamese diacritics, including đ', () => {
    expect(normalizeSearch('  Đường TRẮNG ')).toBe('duong trang');
    expect(filterHomeProducts(items, { ...none, query: 'sua' }).map(item => item.productId)).toEqual([1, 3]);
    expect(filterHomeProducts(items, { ...none, query: 'duong' }).map(item => item.productId)).toEqual([2]);
    expect(filterHomeProducts(items, { ...none, query: 'deo' }).map(item => item.productId)).toEqual([4]);
    expect(filterHomeProducts(items, { ...none, query: 'store b' }).map(item => item.productId)).toEqual([3, 4]);
    expect(filterHomeProducts(items, { ...none, query: 'khong co' })).toEqual([]);
  });

  it('combines category and Store filters', () => {
    expect(filterHomeProducts(items, { ...none, category: 'Sữa & trứng' }).map(item => item.productId)).toEqual([1, 3]);
    expect(filterHomeProducts(items, { ...none, category: 'Sữa & trứng', storeSlug: 'b' }).map(item => item.productId)).toEqual([3]);
  });

  it('lists each category name once, counts Stores and takes a real product image', () => {
    expect(homeCategories(items)).toEqual([
      { name: 'Sữa & trứng', storeCount: 2, imageUrl: '/m.png' },
      { name: 'Đồ khô', storeCount: 1, imageUrl: null },
    ].sort((x, y) => x.name.localeCompare(y.name, 'vi')));
  });

  it('picks promo products only from real products that have an image, one per category', () => {
    expect(promoProducts(items).map(item => item.productId)).toEqual([1]);
    expect(promoProducts([items[1]])).toEqual([]);
    expect(promoProducts([])).toEqual([]);
  });

  it('shows prices with the shared formatter: whole đồng, HALF_UP', () => {
    expect(formatCustomerMoney(STOREFRONT_PRODUCT.sellingPrice)).toBe('32.001 ₫');
    expect(formatCustomerMoney(32000.49)).toBe('32.000 ₫');
  });

  it('suggests product names without accents and prioritizes names that start with the query', () => {
    const products = [product(1, { name: 'Trà xanh túi lọc' }), product(2, { name: 'Bánh trà xanh' }), product(3, { name: 'Cà phê rang xay' })];
    expect(matchingProductNames(products, 'tra xanh').map(item => item.productId)).toEqual([1, 2]);
    expect(matchingProductNames(products, 'ca phe').map(item => item.productId)).toEqual([3]);
    expect(matchingProductNames(products, '   ')).toEqual([]);
  });
});

describe('customer home banner slides', () => {
  it('starts with the decorative welcome slide, then one slide per Store with its own banner and icon', () => {
    const stores = [store('a', { bannerUrl: '/api/public/stores/1/images/b.png', iconUrl: '/api/public/stores/1/images/i.png' }), store('b')];
    const slides = buildBannerSlides(stores);
    expect(slides.map(slide => slide.id)).toEqual(['welcome', 'store-a', 'store-b']);
    expect(slides[1]).toMatchObject({ kind: 'store', storeSlug: 'a', storeName: 'Store a', bannerUrl: '/api/public/stores/1/images/b.png', iconUrl: '/api/public/stores/1/images/i.png' });
    // A Store without a banner keeps null: the view falls back to decorative art, never to invented content.
    expect(slides[2]).toMatchObject({ kind: 'store', bannerUrl: null, iconUrl: null });
  });

  it('caps the Store slides and reuses the decorative art in turn', () => {
    const many = Array.from({ length: HOME_BANNER_STORES + 3 }, (_, index) => store(`s${index}`));
    const slides = buildBannerSlides(many);
    expect(slides).toHaveLength(1 + HOME_BANNER_STORES);
    const art = slides.flatMap(slide => slide.kind === 'store' ? [slide.art] : []);
    expect(art).toEqual(BANNER_ART.slice(0, HOME_BANNER_STORES));
    expect(BANNER_ART.every(item => item.image.startsWith('/images/customer-home/banners/'))).toBe(true);
  });

  it('uses only Store names from the API in Store slides', () => {
    const slide = buildBannerSlides([store('a', { name: 'Tên từ API' })])[1];
    expect(slide).toMatchObject({ label: 'Tên từ API', storeName: 'Tên từ API' });
  });
});

describe('default picture of a Store without its own banner', () => {
  it('shows the grocery picture for food and a neutral one for every other industry', () => {
    expect(defaultStoreImage('FOOD_BEVERAGE')).toBe('/images/customer-home/fresh/freshora-grocery-bag.webp');
    expect(defaultStoreImage(undefined)).toBe('/images/customer-home/fresh/freshora-grocery-bag.webp');
    for (const industry of ['COSMETICS', 'FASHION', 'ELECTRONICS', 'HOUSEHOLD', 'OTHER'] as const) {
      expect(defaultStoreImage(industry)).toBe('/images/customer-home/store-default.svg');
    }
    expect(existsSync('public/images/customer-home/store-default.svg')).toBe(true);
  });
});

describe('catalog price and stock filters', () => {
  const rows: HomeProduct[] = [49999, 50000, 99999, 100000, 199999, 200000].map((price, i) => ({
    ...product(i + 1, { sellingPrice: price, availability: i === 2 ? 'OUT_OF_STOCK' : 'AVAILABLE' }), storeSlug: 'a', storeName: 'Store a',
  }));
  const base = { query: '', category: null, storeSlug: 'a' };
  it('assigns price boundaries to exactly one range', () => {
    expect(['under50', '50to100', '100to200', 'over200'].map(priceRange =>
      filterHomeProducts(rows, { ...base, priceRange: priceRange as 'under50' | '50to100' | '100to200' | 'over200' }).map(p => p.sellingPrice)
    )).toEqual([[49999], [50000, 99999], [100000, 199999], [200000]]);
  });
  it('combines stock, price and saved filters before sorting without changing the catalogue', () => {
    expect(filterHomeProducts(rows, { ...base, inStockOnly: true, priceRange: '50to100' }).map(p => p.productId)).toEqual([2]);
    expect(filterHomeProducts(rows, { ...base, sort: 'priceDesc' }).map(p => p.sellingPrice)).toEqual([200000, 199999, 100000, 99999, 50000, 49999]);
    expect(rows[0].sellingPrice).toBe(49999);
  });
});
