import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BANK_TRANSFER_ENABLED, MANUAL_REFUND_ENABLED } from '../src/config/features';
import { createCustomerApi } from '../src/features/customer/customer.api';
import { createPaymentOperationsApi } from '../src/features/f12/paymentOperations.api';
import { ROLE_PERMISSIONS } from '../src/services/authService';
import { getScreenFromPathname } from '../src/utils/navigationRouter';

test('payment operations have no route, permission or menu entry while bank transfer is off', () => {
  assert.equal(BANK_TRANSFER_ENABLED, false); // off unless VITE_PASPM_BANK_TRANSFER=true
  assert.equal(getScreenFromPathname('/payments/operations'), null);
  assert.equal(getScreenFromPathname('/payment-operations'), null);
  for (const role of Object.values(ROLE_PERMISSIONS)) assert(!role.allowedScreens.includes('payment-operations'));
  const layout = readFileSync(new URL('../src/components/layout/AppLayout.tsx', import.meta.url), 'utf8');
  const entries = layout.split('\n').filter(line => line.includes('screen="payment-operations"'));
  assert.equal(entries.length, 2);
  for (const entry of entries) assert.match(entry, /BANK_TRANSFER_ENABLED &&/);
});

test('the manual refund form is off by default and has its own flag', () => {
  assert.equal(MANUAL_REFUND_ENABLED, false); // off unless VITE_PASPM_MANUAL_REFUND=true
  assert.equal(getScreenFromPathname('/store/orders'), 'store-orders');
  const view = readFileSync(new URL('../src/features/f12/StoreOrdersView.tsx', import.meta.url), 'utf8');
  assert.match(view, /\{MANUAL_REFUND_ENABLED && !readOnly[^\n]*\n\s*&& <RefundForm/);
  assert.equal(view.split('<RefundForm').length, 2);
  assert.doesNotMatch(view, /BANK_TRANSFER_ENABLED/);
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
