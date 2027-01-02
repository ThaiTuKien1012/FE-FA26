import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStoreOrdersApi, isStoreOrderConflict, isStoreOrderForbidden, storeOrderError } from '../src/features/f12/storeOrders.api';
import { canCancelOrder, historyText, nextOrderStatus, orderActions, storeOrdersLocation, storeOrdersPath, statusUpdate } from '../src/features/f12/storeOrders.model';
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
  assert.equal(storeOrdersLocation('?status=EXPIRED').status, 'EXPIRED');
  assert.equal(storeOrdersLocation('?status=unknown').status, undefined);
  assert.equal(storeOrdersPath(1, null, 'READY'), '/store/orders?page=1&status=READY');
  assert.equal(storeOrdersPath(2, '9007199254740993'), '/store/orders?page=2&order=9007199254740993');
  assert.deepEqual(storeOrdersLocation('?page=2&order=9007199254740993'), { page: 2, orderId: '9007199254740993', status: undefined });
  assert.deepEqual(storeOrdersLocation('?page=107374183&order=0'), { page: 0, orderId: null, status: undefined });
});

test('F12 staff orders shows Merchandiser no status actions (read-only, DEC-20261219-01)', () => {
  for (const [status, payment] of [['PENDING_PAYMENT', 'UNPAID'], ['PREPARING', 'UNPAID'], ['READY', 'UNPAID'],
      ['CONFIRMED', 'PAID'], ['PREPARING', 'PAID'], ['READY', 'PAID']]) {
    assert.deepEqual(orderActions('Merchandiser', status, payment), []);
    assert.equal(nextOrderStatus('Merchandiser', status, payment), null);
    assert.equal(canCancelOrder('Merchandiser', status, payment), false);
  }
  assert.deepEqual(orderActions('System Admin', 'CONFIRMED', 'PAID'), []);
});

test('F12 staff orders offers Store Admin only the next valid action for each state', () => {
  assert.deepEqual(orderActions('Store Admin', 'PENDING_PAYMENT', 'UNPAID'), ['PREPARING', 'CANCELLED']);
  assert.deepEqual(orderActions('Store Admin', 'PREPARING', 'UNPAID'), ['READY', 'CANCELLED']);
  assert.deepEqual(orderActions('Store Admin', 'READY', 'UNPAID'), ['COMPLETED', 'CANCELLED']);
  assert.deepEqual(orderActions('Store Admin', 'CONFIRMED', 'PAID'), ['PREPARING', 'CANCELLED']);
  assert.deepEqual(orderActions('Store Admin', 'PREPARING', 'PAID'), ['READY', 'CANCELLED']);
  assert.deepEqual(orderActions('Store Admin', 'READY', 'PAID'), ['COMPLETED', 'CANCELLED']);
  assert.equal(nextOrderStatus('Store Admin', 'PENDING_PAYMENT', 'UNPAID'), 'PREPARING');
  assert.equal(canCancelOrder('Store Admin', 'CONFIRMED', 'PAID'), true);
  for (const status of ['COMPLETED', 'CANCELLED', 'EXPIRED']) {
    for (const payment of ['UNPAID', 'PAID', 'REFUNDED']) assert.deepEqual(orderActions('Store Admin', status, payment), []);
  }
  assert.deepEqual(orderActions('Store Admin', 'PENDING_PAYMENT', 'REVIEW_REQUIRED'), []);
});

test('F12 staff orders explains 403 and status conflicts', async () => {
  for (const [status, code, expected] of [
    [403, undefined, 'Only a Store Admin can change order status. You can still view this order.'],
    [409, 'ORDER_STATUS_CONFLICT', 'This order can no longer move to that status. It may have changed or its pickup hold expired. The current status has been reloaded.'],
  ] as const) {
    const api = createStoreOrdersApi(async () => Response.json(code ? { code } : { error: 'Permission denied' }, { status }));
    const error = await api.advance({ orderId: '1', version: '0', status: 'PREPARING', key: 'k' }).catch(e => e);
    assert.equal(storeOrderError(error), expected);
    assert.equal(isStoreOrderForbidden(error), status === 403);
    assert.equal(isStoreOrderConflict(error), status === 409);
  }
});

test('F12 staff orders reads paginated bare arrays with exact signed Long identifiers', async () => {
  const signal = new AbortController().signal;
  const api = createStoreOrdersApi(async (url, init) => {
    assert.equal(url, '/api/store/orders?page=2&pageSize=20&status=READY');
    assert.deepEqual(init, { signal });
    return new Response('[{"orderId":9007199254740993,"version":2}]');
  });
  assert.deepEqual(await api.list(2, 20, signal, 'READY'), [{ orderId: '9007199254740993', version: '2' }]);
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

test('pickup completion of a READY unpaid order reuses the existing status API', async () => {
  const api = createStoreOrdersApi(async (url, init) => {
    assert.equal(url, '/api/store/orders/32/status');
    assert.equal(init?.method, 'PATCH');
    assert.equal(init?.body, '{"expectedVersion":2,"status":"COMPLETED"}');
    assert.equal(new Headers(init?.headers).get('Idempotency-Key'), 'pickup-key');
    return Response.json({ orderId: 32, fulfillmentStatus: 'COMPLETED', paymentStatus: 'PAID' });
  });
  assert.equal((await api.advance({ orderId: '32', version: '2', status: 'COMPLETED', key: 'pickup-key' })).paymentStatus, 'PAID');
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

test('pending SePay orders may be cancelled but cannot start preparation before payment', () => {
  assert.deepEqual(orderActions('Store Admin', 'PENDING_PAYMENT', 'UNPAID', 'SEPAY_TRANSFER'), ['CANCELLED']);
  assert.equal(nextOrderStatus('Store Admin', 'READY', 'UNPAID', 'SEPAY_TRANSFER'), null);
  assert.equal(nextOrderStatus('Store Admin', 'CONFIRMED', 'PAID', 'SEPAY_TRANSFER'), 'PREPARING');
  assert.equal(nextOrderStatus('Store Admin', 'READY', 'PAID', 'SEPAY_TRANSFER'), 'COMPLETED');
  assert.deepEqual(orderActions('Merchandiser', 'CONFIRMED', 'PAID', 'SEPAY_TRANSFER'), []);
});

test('cancel retries bind the reason and note', () => {
  const first = statusUpdate(null,'12','0','CANCELLED',() => 'a',{reason:'OTHER',note:'Demo'});
  assert.equal(first.note, 'Demo');
  assert.equal(statusUpdate(first,'12','0','CANCELLED',() => 'b',{reason:'OTHER',note:'Demo'}).key, 'a');
  assert.equal(statusUpdate(first,'12','0','CANCELLED',() => 'c',{reason:'OTHER',note:'Changed'}).key, 'c');
});

test('F12 staff order history uses the page labels, never server codes', () => {
  const time = '2027-01-02T01:00:00Z';
  assert.deepEqual(historyText({ status: 'PENDING_PAYMENT', actor: 'CUSTOMER', time }),
    { status: 'Order placed', actor: 'Customer', reason: null, note: null });
  assert.deepEqual(historyText({ status: 'CANCELLED', actor: 'STORE', time, reason: 'OUT_OF_STOCK', note: ' Sold this morning ' }),
    { status: 'Cancelled', actor: 'Store', reason: 'Out of stock', note: 'Sold this morning' });
  assert.deepEqual(historyText({ status: 'EXPIRED', actor: 'SYSTEM', time, reason: null, note: ' ' }),
    { status: 'Expired', actor: 'System', reason: null, note: null });
  assert.equal(historyText({ status: 'NEW_STATE', actor: 'STORE', time }).status, 'New state');
});
