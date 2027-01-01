import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomerApi, type CustomerApiError } from '../src/features/customer/customer.api';
import { canCancelOrder, isQuoteExpired, transferState } from '../src/features/customer/customerCheckout';

const contact = { fullName: 'Test Buyer', phone: '0900000000', email: 'buyer@example.test', note: 'Pickup' };

test('shopping checkout uses authenticated routes and numeric int64 quote IDs', async () => {
  const calls: [string, RequestInit | undefined][] = [];
  const api = createCustomerApi(async () => assert.fail('Checkout must not use public transport'), async (path, init) => {
    calls.push([path, init]);
    return new Response(path.endsWith('/quotes') ? '{"quoteId":9223372036854775807,"cartVersion":3}' : '{"orderId":7,"version":0}');
  });
  const quote = await api.quote('qa-store');
  assert.equal(quote.cartVersion, '3');
  assert.equal((await api.confirmOrder('qa-store', quote.quoteId, 'same-confirm-key', contact)).orderId, '7');
  await api.cancelOrder('qa-store', '7', 'same-cancel-key');
  assert.deepEqual(calls.map(([path, req]) => [path, req?.method, req?.body, new Headers(req?.headers).get('Idempotency-Key')]), [
    ['/api/storefront/qa-store/checkout/quotes', 'POST', undefined, null],
    ['/api/storefront/qa-store/checkout/orders', 'POST', `{"quoteId":9223372036854775807,"contact":${JSON.stringify(contact)}}`, 'same-confirm-key'],
    ['/api/storefront/qa-store/checkout/orders/7/cancel', 'POST', undefined, 'same-cancel-key'],
  ]);
});

test('checkout exposes stale quote and rejects an invalid quote identifier before transport', async () => {
  let calls = 0;
  const api = createCustomerApi(async () => assert.fail(), async () => {
    calls++;
    return Response.json({ code: 'CHECKOUT_QUOTE_STALE' }, { status: 409 });
  });
  await assert.rejects(api.confirmOrder('qa-store', '1', 'confirm', contact), { status: 409, code: 'CHECKOUT_QUOTE_STALE' });
  await assert.rejects(async () => api.confirmOrder('qa-store', '01', 'confirm', contact), { status: 400 });
  assert.equal(calls, 1);
});

test('an order refused for single fields names them in both answers of the server, and nothing else', async () => {
  const refused = async (body: object) => createCustomerApi(async () => assert.fail(), async () => Response.json(body, { status: 400 }))
    .confirmOrder('qa-store', '1', 'confirm', contact).then(() => assert.fail(), (error: CustomerApiError) => error);
  const phone = 'Enter a Vietnamese phone number starting with 0 or +84.';
  // The pickup contact answers a map.
  assert.deepEqual((await refused({ error: 'Invalid pickup contact', fieldErrors: { phone, other: 'x' } })).fieldErrors, { phone });
  // DTO validation answers a list (VALIDATION_ERROR).
  const dto = (...fieldErrors: unknown[]) => refused({ error: 'Invalid request fields', code: 'VALIDATION_ERROR', fieldErrors });
  assert.deepEqual((await dto({ field: 'phone', message: phone }, { field: 'contact.email', message: 'Enter a valid email address.' })).fieldErrors,
    { phone, email: 'Enter a valid email address.' });
  // No field of this form: the customer must still read a general message.
  for (const error of [await dto({ field: 'quoteId', message: 'This field is required.' }), await dto(), await dto(null, 'x', { field: 'phone' }), await refused({ fieldErrors: { other: 'x' } })]) {
    assert.equal(error.fieldErrors, undefined);
    assert.equal(error.text, 'error.invalid');
  }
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

test('SePay uses the authenticated methods endpoint and bodyless attempt writes', async () => {
  const calls: [string, RequestInit | undefined][] = [];
  const api = createCustomerApi(async () => assert.fail('Payment must use authenticated transport'), async (path, init) => {
    calls.push([path, init]);
    return Response.json(path.endsWith('/payment-methods') ? ['PAY_AT_PICKUP', 'SEPAY_TRANSFER', 'UNKNOWN'] : { orderId: 17 });
  });
  assert.deepEqual(await api.paymentMethods('bach-hoa'), ['PAY_AT_PICKUP', 'SEPAY_TRANSFER']);
  assert.equal((await api.confirmOrder('bach-hoa', '7', 'order-key', contact, 'SEPAY_TRANSFER')).orderId, '17');
  await api.createPaymentAttempt('bach-hoa', '17', 'attempt-key');
  await api.createPaymentAttempt('bach-hoa', '17', 'attempt-key');
  assert.equal(calls[1][1]?.body, `{"quoteId":7,"paymentMethod":"SEPAY_TRANSFER","contact":${JSON.stringify(contact)}}`);
  for (const [path, init] of calls.slice(2)) {
    assert.equal(path, '/api/storefront/bach-hoa/checkout/orders/17/payment-attempts');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.body, undefined);
    assert.equal(new Headers(init?.headers).get('Idempotency-Key'), 'attempt-key');
  }
});

test('transfer instructions are available only while an authoritative unpaid attempt is open', () => {
  const expiresAt = '2027-01-02T10:00:00Z';
  const deadline = Date.parse(expiresAt);
  const order = { expiresAt, fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' };
  const attempt = { ...order, orderId: '17', bankCode: 'TEST', accountName: 'Test', accountNumber: '0000123', amount: 65000,
    transferDescription: 'TEST17', transferReference: 'TEST17', createdAt: null, attemptStatus: 'PENDING' };
  assert.equal(transferState(attempt, order, deadline - 1), 'waiting');
  assert.equal(transferState(attempt, order, deadline), 'expired');
  assert.equal(transferState({ ...attempt, amount: 65000.5 }, order, deadline - 1), 'unavailable');
  assert.equal(transferState({ ...attempt, paymentStatus: 'REVIEW_REQUIRED' }, order, deadline - 1), 'review');
  assert.equal(transferState(attempt, { ...order, paymentStatus: 'PAID' }, deadline - 1), 'paid');
  assert.notEqual(transferState(attempt, { ...order, fulfillmentStatus: 'CANCELLED' }, deadline - 1), 'waiting');
});
