import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CustomerCartContents } from '../src/features/customer/components/CustomerCartContents';
import { customerComboPath, customerLoginPath, customerLoginTarget } from '../src/features/customer/customerRoutes';

const target = (path: string) => { const url = new URL(path, 'https://example.invalid'); return customerLoginTarget(url.pathname, url.search); };

test('sign-in from a combo remembers the same Store and combo', () => {
  const login = customerLoginPath('green-market', null, false, false, 3);
  assert.equal(login, '/login?returnStore=green-market&returnBundle=3');
  assert.deepEqual(target(login), { slug: 'green-market', productId: null, bundleNo: 3 });
  assert.equal(customerComboPath('green-market', 3), '/storefront?store=green-market&bundle=3');
});

test('only a safe internal combo return is accepted', () => {
  for (const bad of ['0', '-1', '1.5', 'abc', '03', '99999999999', '2147483648', 'https://evil.invalid', '//evil.invalid']) {
    assert.deepEqual(target('/login?returnStore=green-market&returnBundle=' + encodeURIComponent(bad)), { slug: 'green-market', productId: null }, bad);
  }
  assert.equal(target('/login?returnStore=https%3A%2F%2Fevil.invalid&returnBundle=3'), null);
  assert.equal(target('/login?returnBundle=3'), null);
});

const cartMarkup = (signInRequired: boolean) => renderToStaticMarkup(createElement(CustomerCartContents, {
  onLogin: () => {}, compact: true,
  state: { cart: { store: { storeSlug: 'green-market' }, items: [], subtotal: 0 }, pending: false, needsReload: signInRequired, signInRequired,
    message: '', components: undefined, count: 0, blocked: signInRequired, load: async () => {}, mutate: async () => undefined } as never,
}));

test('a signed-out cart asks to sign in and is not called empty', () => {
  const signedOut = cartMarkup(true);
  assert.match(signedOut, /Sign in/);
  assert.doesNotMatch(signedOut, /cart is empty/i);
  assert.match(cartMarkup(false), /Your cart is empty\./);
});
