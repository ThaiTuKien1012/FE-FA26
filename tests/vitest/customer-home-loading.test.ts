import { describe, expect, it, vi } from 'vitest';
import {
  CATALOGUE_CONCURRENCY, firstPageIsFinal, loadStoreData, type StoreLoad,
} from '../../src/features/customer/customerHomeModel';
import { CustomerApiError } from '../../src/features/customer/customer.api';
import type { StoreHome, StoreProduct } from '../../src/features/customer/customer.types';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';

const product = (productId: number, extra: Partial<StoreProduct> = {}) =>
  ({ ...STOREFRONT_PRODUCT, productId, name: `Product ${productId}`, ...extra }) as StoreProduct;
const home: StoreHome = { store: STOREFRONT_STORE, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [], catalog: [] };
const later = (ms: number) => new Promise(done => setTimeout(done, ms));
const catalogue = (total: number, wait: (page: number) => Promise<unknown> = async () => undefined) =>
  vi.fn(async (_slug: string, query: { page?: number; pageSize?: number }, _signal?: AbortSignal) => {
    const page = query.page ?? 0, size = query.pageSize ?? 12;
    await wait(page);
    return { page, pageSize: size, totalElements: total,
      items: Array.from({ length: Math.max(0, Math.min(size, total - page * size)) }, (_, i) => product(page * size + i + 1)) };
  });
const signal = () => new AbortController().signal;

describe('loading one Store', () => {
  it('reads the first page alone and the others at most three at a time, in the order of the server', async () => {
    let open = 0, peak = 0;
    const products = catalogue(1560, async page => { peak = Math.max(peak, ++open); await later(page % 3 === 1 ? 6 : 1); open--; });
    const parts: number[] = [];
    const data = await loadStoreData({ home: async () => home, products }, 'a', signal(), part => parts.push(part.page?.items.length ?? 0));
    expect(products).toHaveBeenCalledTimes(16);
    expect(peak).toBe(CATALOGUE_CONCURRENCY);
    expect(CATALOGUE_CONCURRENCY).toBe(3);
    expect(data.page?.items.map(item => item.productId)).toEqual(Array.from({ length: 1560 }, (_, i) => i + 1));
    expect(data).toMatchObject({ home, homePending: false, cataloguePending: false });
    // Parts only grow and never have a hole.
    expect(parts).toEqual([...parts].sort((x, y) => x - y));
  });

  it('gives the layout before a slow catalogue and the catalogue before a slow layout', async () => {
    const parts: StoreLoad[] = [];
    await loadStoreData({ home: async () => home, products: catalogue(1, () => later(10)) }, 'a', signal(), part => parts.push(part));
    expect(parts[0]).toMatchObject({ home, homePending: false, cataloguePending: true });
    parts.length = 0;
    await loadStoreData({ home: async () => { await later(10); return home; }, products: catalogue(1) }, 'a', signal(), part => parts.push(part));
    expect(parts[0]).toMatchObject({ homePending: true, cataloguePending: false });
    expect(parts[0].page?.items).toHaveLength(1);
  });

  it('keeps no part of a catalogue when one page fails, and asks for no further page', async () => {
    const products = catalogue(1560, async page => { await later(1); if (page === 2) throw new CustomerApiError(500); });
    const data = await loadStoreData({ home: async () => home, products }, 'a', signal(), () => undefined);
    expect(data).toMatchObject({ home, cataloguePending: false, closed: false });
    expect(data.page).toBeUndefined();
    await later(20);
    expect(products.mock.calls.length).toBeLessThan(8);
  });

  it('keeps the products when the layout fails, and says when the Store has closed', async () => {
    const failed = await loadStoreData({ home: async () => { throw new CustomerApiError(500); }, products: catalogue(2) }, 'a', signal(), () => undefined);
    expect(failed.home).toBeUndefined();
    expect(failed.page?.items).toHaveLength(2);
    expect(failed.closed).toBe(false);
    const closed = await loadStoreData({ home: async () => { throw new CustomerApiError(404); }, products: catalogue(2) }, 'a', signal(), () => undefined);
    expect(closed.closed).toBe(true);
  });

  it('shows a product once when it moves to another page while the pages are read', async () => {
    const pages = [[1, 2, 3], [3, 4, 5], [5, 1, 6]];
    const products = vi.fn(async (_slug: string, query: { page?: number; pageSize?: number }) => ({ page: query.page ?? 0, pageSize: query.pageSize ?? 100, totalElements: (query.pageSize ?? 100) * 3,
      items: pages[query.page ?? 0].map(id => product(id)) }));
    const parts: number[][] = [];
    const data = await loadStoreData({ home: async () => home, products }, 'a', signal(), part => parts.push(part.page?.items.map(item => item.productId) ?? []));
    expect(products).toHaveBeenCalledTimes(3);
    expect(data.page?.items.map(item => item.productId)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const part of parts) expect(new Set(part).size).toBe(part.length);
  });

  it('stops after the customer leaves the Store: no further page and no further part', async () => {
    const abort = new AbortController();
    const products = catalogue(1560, () => later(2));
    const publish = vi.fn();
    const load = loadStoreData({ home: async () => { await later(4); return home; }, products }, 'a', abort.signal, publish);
    abort.abort();
    await expect(load).rejects.toMatchObject({ name: 'AbortError' });
    await later(15);
    expect(products).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('the list while pages are still coming', () => {
  const available = Array.from({ length: 12 }, (_, i) => product(i + 1));
  it('shows the first page early only when later pages cannot change it', () => {
    expect(firstPageIsFinal(available, {}, 12)).toBe(true);
    expect(firstPageIsFinal(available, { sort: 'default' }, 12)).toBe(true);
    expect(firstPageIsFinal(available.slice(1), {}, 12)).toBe(false);
    // Products out of stock come last, so a later product can still come before them.
    expect(firstPageIsFinal([...available.slice(1), product(99, { availability: 'OUT_OF_STOCK' })], {}, 12)).toBe(false);
    for (const sort of ['priceAsc', 'priceDesc', 'name'] as const) expect(firstPageIsFinal(available, { sort }, 12)).toBe(false);
  });
});
