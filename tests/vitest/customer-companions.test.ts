import { expect, it } from 'vitest';
import { cartCrossSellCompanions, customerCompanions } from '../../src/features/customer/customerCompanions';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';
import type { StoreHome, Placement, StoreProduct } from '../../src/features/customer/customer.types';
const product: StoreProduct = { ...STOREFRONT_PRODUCT, availability: 'AVAILABLE' };

it('uses only matching CROSS_SELL/FBT blocks and excludes the current product without changing server data', () => {
  const block = (type: Placement['type'], blockNo: number, ids: number[]): Placement => ({
    type, blockNo, startPosition: blockNo, products: ids.map(productId => ({ ...product, productId })),
  });
  const home: StoreHome = { store: STOREFRONT_STORE, campaignName: 'Campaign', fallbackType: null, catalog: [], zones: [
    { name: 'CROSS_SELL', placements: [block('CROSS_SELL', 1, [31, 32, 33]), block('CROSS_SELL', 2, [40, 41])] },
    { name: 'FBT', placements: [block('FBT', 1, [34, 31])] },
    { name: 'BUNDLE', placements: [block('BUNDLE', 1, [31, 50])] },
  ] };
  const result = customerCompanions(home, 31);
  expect(result.zones.map(z => [z.name, z.placements.flatMap(b => b.products.map(p => p.productId))]))
    .toEqual([['CROSS_SELL', [32, 33]], ['FBT', [34]]]);
  expect(home.zones[0].placements[0].products.map(p => p.productId)).toEqual([31, 32, 33]);
  expect(customerCompanions(home, 99).zones).toEqual([]);
});

it('does not infer companions from the catalogue or a singleton placement', () => {
  const home: StoreHome = { store: STOREFRONT_STORE, campaignName: null, fallbackType: null,
    catalog: [{ categoryId: 1, name: 'Category', products: [product] }],
    zones: [{ name: 'FBT', placements: [{ type: 'FBT', blockNo: 1, startPosition: 1,
      products: [{ ...product, productId: 31 }] }] }] };
  expect(customerCompanions(home, 31).zones).toEqual([]);
  expect(customerCompanions(home, 31).catalog).toEqual([]);
});

it('cart suggestions include only CROSS_SELL blocks containing a cart product', () => {
  const block = (blockNo: number, ids: number[]): Placement => ({
    type: 'CROSS_SELL', blockNo, startPosition: blockNo,
    products: ids.map(productId => ({ ...product, productId, availability: productId === 42 ? 'OUT_OF_STOCK' : 'AVAILABLE' })),
  });
  const home: StoreHome = { store: STOREFRONT_STORE, campaignName: 'Campaign', fallbackType: null, catalog: [], zones: [
    { name: 'CROSS_SELL', placements: [block(1, [31, 32]), block(2, [40, 41, 42]), block(3, [31, 32])] },
  ] };
  expect(cartCrossSellCompanions(home, [31]).map(item => item.productId)).toEqual([32]);
  expect(cartCrossSellCompanions(home, [31, 40]).map(item => item.productId)).toEqual([32, 41]);
  expect(cartCrossSellCompanions(home, [99])).toEqual([]);
});
