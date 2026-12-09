import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoreOrdersApi } from '../src/features/f12/storeOrders.api';
import { nextOrderStatus, storeOrdersLocation, storeOrdersPath, statusUpdate } from '../src/features/f12/storeOrders.model';
import { ROLE_PERMISSIONS } from '../src/services/authService';
import { getScreenFromPathname } from '../src/utils/navigationRouter';

test('F12 staff orders is a private route for both Store staff roles only', () => {
  assert.equal(getScreenFromPathname('/store/orders'), 'store-orders');
  assert(ROLE_PERMISSIONS['Store Admin'].allowedScreens.includes('store-orders'));
  assert(ROLE_PERMISSIONS.Merchandiser.allowedScreens.includes('store-orders'));
  assert(!ROLE_PERMISSIONS['System Admin'].allowedScreens.includes('store-orders'));
  assert(!ROLE_PERMISSIONS['End-Customer'].allowedScreens.includes('store-orders'));
});

test('F12 staff orders preserves page and signed Long ID and rejects malformed URLs', () => {
  assert.equal(storeOrdersPath(2, '9007199254740993'), '/store/orders?page=2&order=9007199254740993');
  assert.deepEqual(storeOrdersLocation('?page=2&order=9007199254740993'), { page: 2, orderId: '9007199254740993' });
  assert.deepEqual(storeOrdersLocation('?page=107374183&order=0'), { page: 0, orderId: null });
});

test('F12 staff orders offers only the next legal action for each role', () => {
  for (const role of ['Store Admin', 'Merchandiser'] as const) {
    assert.equal(nextOrderStatus(role, 'CONFIRMED'), 'PREPARING');
    assert.equal(nextOrderStatus(role, 'PREPARING'), 'READY');
    assert.equal(nextOrderStatus(role, 'COMPLETED'), null);
    assert.equal(nextOrderStatus(role, 'PENDING_PAYMENT'), null);
  }
  assert.equal(nextOrderStatus('Store Admin', 'READY'), 'COMPLETED');
  assert.equal(nextOrderStatus('Merchandiser', 'READY'), null);
  assert.equal(nextOrderStatus('Store Admin', 'PENDING_PAYMENT', 'UNPAID'), 'COMPLETED');
  assert.equal(nextOrderStatus('Merchandiser', 'PENDING_PAYMENT', 'UNPAID'), null);
  assert.equal(nextOrderStatus('Store Admin', 'PENDING_PAYMENT', 'REVIEW_REQUIRED'), null);
  assert.equal(nextOrderStatus('System Admin', 'CONFIRMED'), null);
});

test('F12 staff orders reads paginated bare arrays with exact signed Long identifiers', async () => {
  const signal = new AbortController().signal;
  const api = createStoreOrdersApi(async (url, init) => {
    assert.equal(url, '/api/store/orders?page=2&pageSize=20');
    assert.deepEqual(init, { signal });
    return new Response('[{"orderId":9007199254740993,"version":2}]');
  });
  assert.deepEqual(await api.list(2, 20, signal), [{ orderId: '9007199254740993', version: '2' }]);
});

test('F12 staff order status retries keep the key for the same version and status', () => {
  const first = statusUpdate(null, '32', '2', 'READY', () => 'first');
  assert.equal(statusUpdate(first, '32', '2', 'READY', () => assert.fail('key must be reused')), first);
  assert.equal(statusUpdate(first, '32', '3', 'READY', () => 'second').key, 'second');
});

test('F12 staff order status sends the exact version and status once and preserves a 409', async () => {
  let calls = 0;
  const api = createStoreOrdersApi(async (url, init) => {
    calls += 1;
    assert.equal(url, '/api/store/orders/32/status');
    assert.deepEqual(init, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': 'same-key' },
      body: '{"expectedVersion":9007199254740993,"status":"READY"}',
    });
    return Response.json({ code: 'ORDER_VERSION_CONFLICT' }, { status: 409 });
  });
  await assert.rejects(api.advance({ orderId: '32', version: '9007199254740993', status: 'READY', key: 'same-key' }),
    { status: 409, code: 'ORDER_VERSION_CONFLICT' });
  assert.equal(calls, 1);
});

test('pickup completion sends version zero and reuses the existing status API', async () => {
  const api = createStoreOrdersApi(async (url, init) => {
    assert.equal(url, '/api/store/orders/32/status');
    assert.equal(init?.method, 'PATCH');
    assert.equal(init?.body, '{"expectedVersion":0,"status":"COMPLETED"}');
    assert.equal(new Headers(init?.headers).get('Idempotency-Key'), 'pickup-key');
    return Response.json({ orderId: 32, fulfillmentStatus: 'COMPLETED', paymentStatus: 'PAID' });
  });
  assert.equal((await api.advance({ orderId: '32', version: '0', status: 'COMPLETED', key: 'pickup-key' })).paymentStatus, 'PAID');
});

test('F12 staff order detail preserves a missing or foreign Store response', async () => {
  const signal = new AbortController().signal;
  const api = createStoreOrdersApi(async (url, init) => {
    assert.equal(url, '/api/store/orders/32');
    assert.deepEqual(init, { signal });
    return Response.json({ error: 'Order not found' }, { status: 404 });
  });
  await assert.rejects(api.detail('32', signal), { status: 404 });
});
