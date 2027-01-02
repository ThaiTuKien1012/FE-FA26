import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomerApi } from '../src/features/customer/customer.api';
import * as customerRoutes from '../src/features/customer/customerRoutes';
import { getScreenFromPathname } from '../src/utils/navigationRouter';

test('Order History reads the scoped array page and preserves int64 order identifiers', async () => {
  const calls: string[] = [];
  const api = createCustomerApi(async () => assert.fail('Order History must not use the public transport'),
    async (path, init) => {
      calls.push(path);
      assert.equal(init?.method ?? 'GET', 'GET');
      return new Response('[{"orderId":9223372036854775807,"version":5}]');
    });
  const rows = await api.orders('qa-shop', 1, 20);
  assert.deepEqual(calls, ['/api/storefront/qa-shop/checkout/orders?page=1&pageSize=20']);
  assert.equal(rows[0].orderId, '9223372036854775807');
  assert.equal(rows[0].version, '5');
});

test('Order Detail uses the authenticated transport and does not probe after a 404', async () => {
  const calls: string[] = [];
  const api = createCustomerApi(async () => assert.fail('Order Detail must not use the public transport'),
    async path => { calls.push(path); return Response.json({ error: 'Not found' }, { status: 404 }); });
  await assert.rejects(api.order('qa-shop', '17'), { status: 404 });
  assert.deepEqual(calls, ['/api/storefront/qa-shop/checkout/orders/17']);
});

test('Orders deep links retain their Store and order through sign-in without accepting unsafe IDs', () => {
  assert.equal(getScreenFromPathname('/orders/'), 'customer-orders');
  assert.equal(customerRoutes.customerOrdersPath('qa-shop', '17', 1), '/orders?store=qa-shop&order=17&page=1');
  assert.deepEqual(customerRoutes.customerLoginTarget('/login', '?returnOrders=1&returnStore=qa-shop&returnOrder=17'),
    { slug: 'qa-shop', productId: null, orders: true, orderId: '17' });
  assert.deepEqual(customerRoutes.customerLoginTarget('/login', '?returnOrders=1&returnStore=../x&returnOrder=0'),
    { slug: null, productId: null, orders: true, orderId: null });
});

test('filter follows the customer page and detail link', async () => {
  assert.equal(customerRoutes.customerOrdersPath('demo','12',2,'CANCELLED'), '/orders?store=demo&order=12&page=2&filter=CANCELLED');
  const calls: string[] = [];
  const api = createCustomerApi(async () => assert.fail(), async path => { calls.push(path); return new Response('[]'); });
  await api.orders('demo',2,10,undefined,'IN_PROGRESS');
  assert.equal(calls[0], '/api/storefront/demo/checkout/orders?page=2&pageSize=10&filter=IN_PROGRESS');
});
