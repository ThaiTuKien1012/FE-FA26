import { describe, expect, it } from 'vitest';
import {
  RECOMMENDATION_CAPS, anchorOf, cartCrossSell, cartFbtSuggestion, crossSellMatches, featuredBannerProducts,
  productCombos, productCrossSell, productFbt, storeCombos,
} from '../../src/features/customer/customerRecommendationPlacements';
import type { PlacedProduct, Placement, StoreHome, StoreProduct } from '../../src/features/customer/customer.types';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';

const product = (productId: number, availability: StoreProduct['availability'] = 'AVAILABLE'): StoreProduct =>
  ({ ...STOREFRONT_PRODUCT, productId, name: `Sản phẩm ${productId}`, availability });
const block = (type: Placement['type'], blockNo: number, ids: number[], extra: Partial<Placement> = {}): Placement =>
  ({ type, blockNo, startPosition: blockNo, products: ids.map(id => product(id)), ...extra });
const home = (...placements: Placement[]): StoreHome => ({
  store: STOREFRONT_STORE, campaignName: 'Chiến dịch', fallbackType: null, catalog: [],
  zones: ['BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT'].map(name => ({ name, placements: placements.filter(item => item.type === name) })),
});
const ids = (items: PlacedProduct[]) => items.map(({ product }) => product.productId);

describe('anchor and containment fallback', () => {
  it('treats an absent and a null anchor the same', () => {
    expect(anchorOf(block('CROSS_SELL', 1, [1, 2]))).toBeNull();
    expect(anchorOf(block('CROSS_SELL', 1, [1, 2], { anchorProductId: null }))).toBeNull();
    expect(anchorOf(block('CROSS_SELL', 1, [1, 2], { anchorProductId: 1 }))).toBe(1);
  });
  it('matches by anchor when present, otherwise by containment', () => {
    expect(crossSellMatches(block('CROSS_SELL', 1, [1, 2], { anchorProductId: 1 }), new Set([1]))).toBe(true);
    expect(crossSellMatches(block('CROSS_SELL', 1, [1, 2], { anchorProductId: 1 }), new Set([2])), 'contained but not the anchor').toBe(false);
    expect(crossSellMatches(block('CROSS_SELL', 1, [2, 3], { anchorProductId: 1 }), new Set([1])), 'anchor not shown in the block').toBe(true);
    for (const extra of [{}, { anchorProductId: null }]) {
      expect(crossSellMatches(block('CROSS_SELL', 1, [1, 2], extra), new Set([2]))).toBe(true);
      expect(crossSellMatches(block('CROSS_SELL', 1, [1, 2], extra), new Set([9]))).toBe(false);
    }
  });
});

describe('product detail', () => {
  const view = home(
    block('CROSS_SELL', 1, [1, 3, 4], { anchorProductId: 1 }),
    block('CROSS_SELL', 2, [5, 1, 6], { anchorProductId: 5 }), // contains 1, but its anchor is 5
    block('CROSS_SELL', 3, [7, 1, 3]), // no anchor (older backend / mixed): containment
    block('FBT', 1, [8, 1, 9]), block('FBT', 2, [2, 10]),
    block('BUNDLE', 1, [1, 11]), block('BUNDLE', 2, [12, 13]), block('BUNDLE', 3, [1]),
  );
  it('cross-sell: anchored blocks of this product plus anchorless blocks containing it, deduped, without itself', () => {
    expect(ids(productCrossSell(view, 1))).toEqual([3, 4, 7]);
    expect(ids(productCrossSell(view, 5))).toEqual([1, 6]);
    expect(ids(productCrossSell(view, 6)), 'contained in an anchored block only').toEqual([]);
  });
  it('cross-sell works on a backend without the field (containment only)', () => {
    const old = home(block('CROSS_SELL', 1, [5, 1, 6]), block('CROSS_SELL', 2, [9, 8]));
    expect(ids(productCrossSell(old, 1))).toEqual([5, 6]);
    expect(ids(productCrossSell(old, 6))).toEqual([5, 1]);
  });
  it('FBT: other products of FBT blocks containing this product; a singleton or the catalogue gives nothing', () => {
    expect(ids(productFbt(view, 1))).toEqual([8, 9]);
    expect(productFbt(home(block('FBT', 1, [1])), 1)).toEqual([]);
    expect(productFbt({ ...home(), catalog: [{ categoryId: 1, name: 'x', products: [product(2)] }] }, 1)).toEqual([]);
    expect(productFbt(undefined, 1)).toEqual([]);
  });
  it('FBT: combines a public selection split into single-product blocks', () => {
    const split = home(block('FBT', 1, [16]), block('FBT', 2, [17]), block('FBT', 3, [18]));
    expect(ids(productFbt(split, 16))).toEqual([17, 18]);
    expect(ids(productFbt(split, 17))).toEqual([16, 18]);
    expect(cartFbtSuggestion(split, [17])?.product.productId).toBe(16);
    expect(cartFbtSuggestion(split, [17, 16])?.product.productId).toBe(18);
    expect(cartFbtSuggestion(split, [17], [16])?.product.productId).toBe(18);
    expect(cartFbtSuggestion(split, [16, 17, 18])).toBeNull();
    expect(ids(productFbt(home(block('FBT', 1, [16, 17]), block('FBT', 2, [18])), 18))).toEqual([]);
  });
  it('related combos: BUNDLE blocks with at least two products that contain this product', () => {
    expect(productCombos(view, 1).map(item => item.blockNo)).toEqual([1]);
    expect(productCombos(view, 13).map(item => item.blockNo)).toEqual([2]);
    expect(productCombos(view, 99)).toEqual([]);
  });
  it('caps at eight products and never mutates the server data', () => {
    const many = home(block('FBT', 1, [1, ...Array.from({ length: 12 }, (_, i) => 20 + i)]));
    const before = JSON.stringify(many);
    expect(productFbt(many, 1)).toHaveLength(RECOMMENDATION_CAPS.FBT);
    expect(JSON.stringify(many)).toBe(before);
  });
});

describe('Store page', () => {
  it('uses a server-issued key for a valid bundle with a hidden component', () => {
    const partial = block('BUNDLE', 1, [12], { bundleKey: 'valid-persisted-block' });
    const invalid = block('BUNDLE', 2, [13]);
    expect(storeCombos(home(partial, invalid)).map(item => item.blockNo)).toEqual([1]);
    expect(productCombos(home(partial, invalid), 12)).toEqual([]);
  });

  it('featured: BANNER products in response order, deduped, at most three', () => {
    expect(ids(featuredBannerProducts(home(block('BANNER', 1, [4, 2]), block('BANNER', 2, [2, 6, 7]))))).toEqual([4, 2, 6]);
    expect(featuredBannerProducts(home())).toEqual([]);
  });
  it('combos: BUNDLE blocks with at least two products, at most four', () => {
    const view = home(...[1, 2, 3, 4, 5].map(n => block('BUNDLE', n, [n * 10, n * 10 + 1])), block('BUNDLE', 9, [99]));
    expect(storeCombos(view).map(item => item.blockNo)).toEqual([1, 2, 3, 4]);
  });
});

describe('cart', () => {
  const view = home(
    block('CROSS_SELL', 1, [1, 3, 4], { anchorProductId: 1 }),
    block('CROSS_SELL', 2, [2, 1, 5], { anchorProductId: 2 }),
    block('CROSS_SELL', 3, [6, 7]),
    { ...block('CROSS_SELL', 4, [1, 8]), products: [product(1), product(8, 'OUT_OF_STOCK')] },
    block('FBT', 1, [9, 10]), block('FBT', 2, [1, 3, 11]),
  );
  it('cross-sell: anchored on a cart product (fallback: containing one), excluding cart products and out-of-stock', () => {
    expect(ids(cartCrossSell(view, [1]))).toEqual([3, 4]);
    expect(ids(cartCrossSell(view, [1, 3]))).toEqual([4]);
    expect(ids(cartCrossSell(view, [2]))).toEqual([1, 5]);
    expect(ids(cartCrossSell(view, [7]))).toEqual([6]);
    expect(cartCrossSell(view, [])).toEqual([]);
    expect(cartCrossSell(view, [99])).toEqual([]);
  });
  it('cross-sell: deduped and at most eight', () => {
    const many = home(block('CROSS_SELL', 1, [1, ...Array.from({ length: 6 }, (_, i) => 20 + i)], { anchorProductId: 1 }),
      block('CROSS_SELL', 2, [2, 20, 21, ...Array.from({ length: 6 }, (_, i) => 40 + i)], { anchorProductId: 2 }));
    const result = ids(cartCrossSell(many, [1, 2]));
    expect(result).toHaveLength(8);
    expect(new Set(result).size).toBe(8);
  });
  it('one FBT suggestion from the first FBT block with a cart product, skipping cart and already suggested products', () => {
    expect(cartFbtSuggestion(view, [1])).toMatchObject({ trigger: { productId: 1 }, product: { productId: 3 } });
    expect(cartFbtSuggestion(view, [1], [3])).toMatchObject({ product: { productId: 11 } });
    expect(cartFbtSuggestion(view, [1, 3, 11])).toBeNull();
    expect(cartFbtSuggestion(view, [10])).toMatchObject({ trigger: { productId: 10 }, product: { productId: 9 } });
    expect(cartFbtSuggestion(view, [])).toBeNull();
    expect(cartFbtSuggestion(undefined, [1])).toBeNull();
  });
});

import shelfLayouts from '../fixtures/shelf-layouts.json';

it.each(shelfLayouts)('matches ShelfService.placed for $name', ({ starts, cart, home: raw, expected }) => {
  const layout = raw as unknown as StoreHome;
  const cross = ids(cart ? cartCrossSell(layout, starts) : productCrossSell(layout, starts[0]));
  const compact = cartFbtSuggestion(layout, starts, cross);
  const fbt = cart ? (compact ? [compact.product.productId] : []) : ids(productFbt(layout, starts[0]));
  expect([...new Set([...cross, ...fbt])]).toEqual(expected);
});
