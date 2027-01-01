import { describe, expect, it } from 'vitest';
import { highlightSections, homeHighlightSections, HIGHLIGHT_LIMIT, HIGHLIGHT_ORDER } from '../../src/features/customer/customerHighlights';
import { english } from '../../src/i18n/translate';
import type { StoreHome, StoreProduct } from '../../src/features/customer/customer.types';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';

const product = (productId: number): StoreProduct => ({ ...STOREFRONT_PRODUCT, productId, name: `Sản phẩm ${productId}`, availability: 'AVAILABLE' });
const section = (key: string, ...ids: number[]) => ({ key, products: ids.map(product) });
const fallback = (highlights?: unknown, store = STOREFRONT_STORE): StoreHome => ({
  store, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [], catalog: [], ...(highlights === undefined ? {} : { highlights }),
}) as StoreHome;
const ids = (sections: { products: { productId: number }[] }[]) => sections.map(item => item.products.map(p => p.productId));

const HIGHLIGHT_TITLES = Object.fromEntries(HIGHLIGHT_ORDER.map(key => [key, english(`row.${key}`)]));

describe('cold-start highlight sections of one Store', () => {
  it('uses the Vietnamese titles in the fixed order, whatever order the response has', () => {
    const result = highlightSections(fallback([section('NEW_ARRIVALS', 9), section('SEASONAL', 5), section('PUSH_PRIORITY', 1)]));
    expect(result.map(item => item.title)).toEqual(['Priority to sell today', 'In season', 'New arrivals']);
    expect(result.map(item => item.key)).toEqual(['PUSH_PRIORITY', 'SEASONAL', 'NEW_ARRIVALS']);
    expect(HIGHLIGHT_TITLES.PUSH_PRIORITY).toBe('Priority to sell today');
  });
  it('has an English title for every key (the home and the Store page are English)', () => {
    expect(HIGHLIGHT_TITLES).toEqual({ PUSH_PRIORITY: 'Priority to sell today', SEASONAL: 'In season', NEW_ARRIVALS: 'New arrivals' });
  });
  it('treats a missing or malformed highlights field as no sections', () => {
    expect(highlightSections(undefined)).toEqual([]);
    expect(highlightSections(fallback())).toEqual([]);
    expect(highlightSections(fallback('nope'))).toEqual([]);
    expect(highlightSections(fallback([null, { key: 'SEASONAL' }, { key: 'SEASONAL', products: 'x' }]))).toEqual([]);
  });
  it('shows nothing when a campaign is active, even if highlights were sent', () => {
    expect(highlightSections({ ...fallback([section('PUSH_PRIORITY', 1)]), fallbackType: null, campaignName: 'C' })).toEqual([]);
  });
  it('omits empty sections and ignores unknown keys', () => {
    expect(ids(highlightSections(fallback([section('PUSH_PRIORITY'), section('SEASONAL', 2), section('DISCOUNTS', 3)])))).toEqual([[2]]);
  });
  it('shows a product only in the first section it belongs to', () => {
    const result = highlightSections(fallback([section('PUSH_PRIORITY', 1, 2), section('SEASONAL', 2, 3), section('NEW_ARRIVALS', 3, 1, 4)]));
    expect(ids(result)).toEqual([[1, 2], [3], [4]]);
  });
  it('drops a section that only repeats earlier products, and repeats inside one section', () => {
    expect(ids(highlightSections(fallback([section('PUSH_PRIORITY', 1, 1, 2), section('NEW_ARRIVALS', 2, 1)])))).toEqual([[1, 2]]);
  });
  it('keeps at most eight products per section after deduplication', () => {
    const many = Array.from({ length: 12 }, (_, index) => index + 1);
    const result = highlightSections(fallback([section('PUSH_PRIORITY', 1, 2), section('NEW_ARRIVALS', ...many)]));
    expect(HIGHLIGHT_LIMIT).toBe(8);
    expect(result[1].products.map(p => p.productId)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe('cold-start highlight sections of the customer home', () => {
  const second = { ...STOREFRONT_STORE, storeSlug: 'second', name: 'Cửa hàng 2' };
  const data = (home: StoreHome | undefined, store = home?.store ?? STOREFRONT_STORE) => ({ store, home });
  it('merges the Stores per section, interleaved, tagged with their Store; the same product ID in two Stores stays', () => {
    const result = homeHighlightSections([
      data(fallback([section('PUSH_PRIORITY', 1, 2), section('NEW_ARRIVALS', 7)])),
      data(fallback([section('PUSH_PRIORITY', 1, 3)], second)),
    ]);
    expect(result.map(item => item.key)).toEqual(['PUSH_PRIORITY', 'NEW_ARRIVALS']);
    expect(result[0].products.map(p => `${p.storeSlug}/${p.productId}`)).toEqual([`${STOREFRONT_STORE.storeSlug}/1`, 'second/1', `${STOREFRONT_STORE.storeSlug}/2`, 'second/3']);
    expect(result[0].products[1].storeName).toBe('Cửa hàng 2');
  });
  it('applies the first-section rule per Store and ignores Stores with a campaign or without a home', () => {
    const result = homeHighlightSections([
      data(fallback([section('PUSH_PRIORITY', 1), section('SEASONAL', 1, 2)])),
      data({ ...fallback([section('PUSH_PRIORITY', 5)], second), fallbackType: null }),
      data(undefined, { ...second, storeSlug: 'down' }),
    ]);
    expect(result.map(item => item.products.map(p => p.productId))).toEqual([[1], [2]]);
  });
  it('caps each home section at eight products', () => {
    const many = (from: number) => section('SEASONAL', ...Array.from({ length: 8 }, (_, index) => from + index));
    expect(homeHighlightSections([data(fallback([many(1)])), data(fallback([many(100)], second))])[0].products).toHaveLength(8);
  });
});
