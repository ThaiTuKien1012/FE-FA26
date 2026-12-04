import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomerApi } from '../src/features/customer/customer.api';
import { canCancelOrder, isQuoteExpired } from '../src/features/customer/customerCheckout';

test('shopping checkout uses authenticated routes and numeric int64 quote IDs', async () => {
  const calls: [string, RequestInit | undefined][] = [];
  const api = createCustomerApi(async () => assert.fail('Checkout must not use public transport'), async (path, init) => {
    calls.push([path, init]);
    return new Response(path.endsWith('/quotes') ? '{"quoteId":9223372036854775807,"cartVersion":3}' : '{"orderId":7,"version":0}');
  });
  const quote = await api.quote('qa-store');
  assert.equal(quote.cartVersion, '3');
  assert.equal((await api.confirmOrder('qa-store', quote.quoteId, 'same-confirm-key')).orderId, '7');
  await api.cancelOrder('qa-store', '7', 'same-cancel-key');
  assert.deepEqual(calls.map(([path, req]) => [path, req?.method, req?.body, new Headers(req?.headers).get('Idempotency-Key')]), [
    ['/api/storefront/qa-store/checkout/quotes', 'POST', undefined, null],
    ['/api/storefront/qa-store/checkout/orders', 'POST', '{"quoteId":9223372036854775807}', 'same-confirm-key'],
    ['/api/storefront/qa-store/checkout/orders/7/cancel', 'POST', undefined, 'same-cancel-key'],
  ]);
});

test('checkout exposes stale quote and rejects an invalid quote identifier before transport', async () => {
  let calls = 0;
  const api = createCustomerApi(async () => assert.fail(), async () => {
    calls++;
    return Response.json({ code: 'CHECKOUT_QUOTE_STALE' }, { status: 409 });
  });
  await assert.rejects(api.confirmOrder('qa-store', '1', 'confirm'), { status: 409, code: 'CHECKOUT_QUOTE_STALE' });
  await assert.rejects(async () => api.confirmOrder('qa-store', '01', 'confirm'), { status: 400 });
  assert.equal(calls, 1);
});

test('quote expiry and cancel eligibility respect the exact expiry boundary and both states', () => {
  const expiresAt = '2026-12-04T01:00:00Z';
  const expiration = Date.parse(expiresAt);
  const order = { expiresAt, fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' };
  assert.equal(isQuoteExpired(expiresAt, expiration - 1), false);
  assert.equal(isQuoteExpired(expiresAt, expiration), true);
  assert.equal(isQuoteExpired('bad date', expiration), true);
  assert.equal(canCancelOrder(order, expiration - 1), true);
  assert.equal(canCancelOrder(order, expiration), false);
  assert.equal(canCancelOrder({ ...order, paymentStatus: 'PAID' }, expiration - 1), false);
  assert.equal(canCancelOrder({ ...order, fulfillmentStatus: 'CONFIRMED' }, expiration - 1), false);
});
