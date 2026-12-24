import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomerApi } from '../src/features/customer/customer.api';
import { createPaymentOperationsApi } from '../src/features/f12/paymentOperations.api';
import { ROLE_PERMISSIONS } from '../src/services/authService';
import { getScreenFromPathname } from '../src/utils/navigationRouter';

test('payment operations are routed only to Store and System Admin', () => {
  assert.equal(getScreenFromPathname('/payments/operations'), 'payment-operations');
  assert(ROLE_PERMISSIONS['Store Admin'].allowedScreens.includes('payment-operations'));
  assert(ROLE_PERMISSIONS['System Admin'].allowedScreens.includes('payment-operations'));
  assert(!ROLE_PERMISSIONS.Merchandiser.allowedScreens.includes('payment-operations'));
  assert(!ROLE_PERMISSIONS['End-Customer'].allowedScreens.includes('payment-operations'));
});

test('customer payment read keeps scoped order ID and nullable transfer details', async () => {
  const api = createCustomerApi(async () => assert.fail('payment requires auth'), async (path, init) => {
    assert.equal(path, '/api/storefront/qa-shop/checkout/orders/17/payment');
    assert.equal(init?.method ?? 'GET', 'GET');
    return new Response('{"orderId":9223372036854775807,"paymentStatus":"UNPAID","attemptStatus":null,"bankCode":null,"accountNumber":null,"accountName":null,"amount":null,"transferReference":null,"transferDescription":null,"createdAt":null,"expiresAt":null}');
  });
  const payment = await api.payment('qa-shop', '17');
  assert.equal(payment.orderId, '9223372036854775807');
  assert.equal(payment.transferReference, null);
});

test('Store account and refund use the exact BE routes and request fields', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createPaymentOperationsApi(async (path, init) => {
    calls.push({ path, init });
    if (path.endsWith('/refunds')) return new Response('{"refundId":9223372036854775807,"orderId":17,"amount":100,"reason":"Return","reference":"R-1","createdAt":"2026-12-24T00:00:00Z"}');
    return Response.json({ configured: true, bankCode: 'VCB', accountNumber: '123', accountName: 'Store', version: 2 });
  });
  assert.equal((await api.account()).configured, true);
  await api.saveAccount({ bankCode: 'VCB', accountNumber: '123', accountName: 'Store' });
  assert.equal((await api.refund('17', { amount: 100, reason: 'Return', reference: 'R-1' }, 'refund-key')).refundId, '9223372036854775807');
  assert.equal(calls[0].path, '/api/store/payments/sepay/account');
  assert.equal(calls[1].init?.method, 'PUT');
  assert.equal(calls[1].init?.body, '{"bankCode":"VCB","accountNumber":"123","accountName":"Store"}');
  assert.equal(calls[2].path, '/api/store/orders/17/refunds');
  assert.equal(calls[2].init?.method, 'POST');
  assert.equal(new Headers(calls[2].init?.headers).get('Idempotency-Key'), 'refund-key');
});

test('both reconciliation scopes list and resolve audit decisions without payment writes', async () => {
  const calls: { path: string; init?: RequestInit }[] = [];
  const api = createPaymentOperationsApi(async (path, init) => {
    calls.push({ path, init });
    return path.endsWith('/resolve') ? new Response('', { status: 200 })
      : new Response('[{"eventId":9223372036854775807,"status":"MANUAL_REVIEW","direction":"IN","amount":100,"receivedAt":"2026-12-24T00:00:00Z","transferReference":"X"}]');
  });
  assert.equal((await api.reconciliation('store', 2))[0].eventId, '9223372036854775807');
  await api.resolve('store', '17', { resolution: 'ACKNOWLEDGED', reason: 'Checked' }, 'store-key');
  await api.reconciliation('system', 0);
  await api.resolve('system', '18', { resolution: 'DISMISSED', reason: 'Duplicate', reference: 'R-2' }, 'system-key');
  assert.equal(calls[0].path, '/api/store/payments/reconciliation?page=2&pageSize=20');
  assert.equal(calls[1].path, '/api/store/payments/reconciliation/17/resolve');
  assert.equal(calls[1].init?.body, '{"resolution":"ACKNOWLEDGED","reason":"Checked"}');
  assert.equal(calls[2].path, '/api/system/payments/reconciliation?page=0&pageSize=20');
  assert.equal(calls[3].path, '/api/system/payments/reconciliation/18/resolve');
  assert.equal(new Headers(calls[3].init?.headers).get('Idempotency-Key'), 'system-key');
});
