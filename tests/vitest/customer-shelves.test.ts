import { expect, it } from 'vitest';
import { createCustomerApi } from '../../src/features/customer/customer.api';
import { shelfMode } from '../../src/features/customer/customerShelves';

it('keeps guest shelf reads public and private reads bound to the session, never a supplied customer ID', async () => {
  const calls: string[] = [];
  const request = (scope: string) => async (path: string, init?: RequestInit) => {
    expect(init?.body).toBeUndefined();
    expect(init?.signal).toBe(signal);
    calls.push(scope + path);
    return new Response('[]');
  };
  const signal = new AbortController().signal;
  const api = createCustomerApi(request('public'), request('private'));
  await api.categoryShelves('demo-a', signal);
  await api.categoryShelf('demo-a', 8, [], false, signal);
  await api.relatedProducts('demo-a', 8, false, signal);
  await api.relatedProducts('demo-a', 8, true, signal);
  await api.relatedProducts('demo-a', 'cart', true, signal);
  await api.categoryShelf('demo-a', 'cart', [4, 5], false, signal);
  await api.categoryShelf('demo-a', 'cart', [], true, signal);
  expect(calls.map(value => value.replace('/api/storefront/demo-a/', '/'))).toEqual([
    'public/category-shelves', 'public/products/8/category-shelf', 'public/products/8/related-products',
    'private/products/8/related-products', 'private/cart/related-products',
    'private/cart/category-shelf?exclude=4,5', 'private/cart/category-shelf?standalone=true',
  ]);
});

for (const page of ['detail', 'cart']) {
  it.each([[1, 0], [0, 1], [1, 1]])(page + ' keeps mined rows (%i FBT, %i cross-sell)', (fbt, cross) => {
    expect(shelfMode(true, true, fbt + cross)).toBe('placed');
  });
  it(page + ' only borrows when an active home was actually loaded', () => {
    expect(shelfMode(true, true, 0)).toBe('fallback');
    expect(shelfMode(false, true, 0)).toBe('standalone');
    expect(shelfMode(true, false, 0)).toBe('standalone');
  });
}

import { shelfTitle } from '../../src/features/customer/customerShelves';

it.each([
  ['CATEGORY', 'Bánh', 'Bánh'],
  ['MORE_IN', 'Coffee', 'More in Coffee'],
  ['MORE_FROM_STORE', 'Milk', 'More from this store'],
  ['CART', null, "More like what's in your cart"],
] as const)('translates shelf type %s in the browser', (type, name, expected) => {
  expect(shelfTitle({ type, name })).toBe(expected);
});
