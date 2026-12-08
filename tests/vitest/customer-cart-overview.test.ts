import { describe, expect, it } from 'vitest';
import { customerCartsItemCount, loadCustomerCartsOverview, nonEmptyCustomerCarts } from '../../src/features/customer/customerCartOverview';
import type { createCustomerApi } from '../../src/features/customer/customer.api';
import type { CartView, StoreSummary } from '../../src/features/customer/customer.types';

const stores: StoreSummary[] = ['store-a', 'store-b', 'store-c'].map(storeSlug => ({ storeSlug, name: storeSlug, iconUrl: null, bannerUrl: null }));
const cart = (store: StoreSummary, quantity: number): CartView => ({
  cartId: null, store, version: '0', currency: 'VND', updatedAt: null,
  items: quantity ? [{ itemId: `${store.storeSlug}-item`, productId: 1, name: store.name, imageUrl: null,
    unit: 'item', quantity, unitPrice: 1000, lineTotal: quantity * 1000, state: 'AVAILABLE' }] : [],
  subtotal: quantity * 1000,
});

describe('all-store cart overview', () => {
  it('shows items from separate stores together while keeping their carts separate', async () => {
    const reader = {
      stores: async () => stores,
      getCart: async (slug: string) => cart(stores.find(store => store.storeSlug === slug)!, slug === 'store-a' ? 2 : slug === 'store-b' ? 1 : 0),
    } as Pick<ReturnType<typeof createCustomerApi>, 'stores' | 'getCart'>;
    const overview = await loadCustomerCartsOverview(new AbortController().signal, reader);
    expect(nonEmptyCustomerCarts(overview).map(item => item.store.storeSlug)).toEqual(['store-a', 'store-b']);
    expect(customerCartsItemCount(nonEmptyCustomerCarts(overview))).toBe(3);
    expect(overview.failedStores).toEqual([]);
  });

  it('retains successful store carts if another store fails to load', async () => {
    const reader = {
      stores: async () => stores,
      getCart: async (slug: string) => {
        if (slug === 'store-b') throw new Error('offline');
        return cart(stores.find(store => store.storeSlug === slug)!, 1);
      },
    } as Pick<ReturnType<typeof createCustomerApi>, 'stores' | 'getCart'>;
    const overview = await loadCustomerCartsOverview(new AbortController().signal, reader);
    expect(overview.carts.map(item => item.store.storeSlug)).toEqual(['store-a', 'store-c']);
    expect(overview.failedStores.map(item => item.storeSlug)).toEqual(['store-b']);
  });
});
