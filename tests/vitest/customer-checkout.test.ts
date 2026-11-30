import { describe, expect, it } from 'vitest';
import {
  CheckoutError, MOCK_BANK, checkoutErrorMessage, checkoutOutcome, checkoutTotals, createApiCheckoutSource,
  createMockCheckoutSource, formatExactVnd, idempotencyKey,
} from '../../src/features/customer/checkout/checkout.data';
import { CHECKOUT_DATA_SOURCE } from '../../src/features/customer/checkout/checkout.config';
import type { CartView } from '../../src/features/customer/customer.types';
import { STOREFRONT_STORE } from '../storefront.fixtures';

const line = (productId: number, quantity: number, unitPrice: number, state: 'AVAILABLE' | 'OUT_OF_STOCK' = 'AVAILABLE') =>
  ({ itemId: String(productId), productId, name: `Sản phẩm ${productId}`, imageUrl: null, unit: 'hộp', quantity, unitPrice, lineTotal: unitPrice * quantity, state });
const cart = (...items: ReturnType<typeof line>[]): CartView => ({ cartId: '41', store: STOREFRONT_STORE, version: '7', currency: 'VND', updatedAt: null,
  items, subtotal: items.reduce((sum, item) => sum + item.lineTotal, 0) });
const clock = () => new Date('2026-12-01T03:00:00Z');
const mock = (scenario?: Parameters<typeof createMockCheckoutSource>[0] extends infer O ? O extends { scenario?: infer S } ? S : never : never) =>
  createMockCheckoutSource({ scenario, now: clock, storage: null });

describe('setting and totals', () => {
  it('defaults to mock data in this PR', () => expect(CHECKOUT_DATA_SOURCE).toBe('mock'));
  it('maps subtotal, discount and total as given; a discount only when the contract returns one', () => {
    expect(checkoutTotals({ subtotal: 47001, savings: 0, totalAmount: 47001 })).toEqual({ subtotal: 47001, discount: null, total: 47001 });
    expect(checkoutTotals({ subtotal: 47001, savings: 1050.03, totalAmount: 45950.97 })).toEqual({ subtotal: 47001, discount: 1050.03, total: 45950.97 });
  });
  it('keeps the exact transfer amount', () => {
    expect(formatExactVnd(21000.5)).toBe('21.000,5 ₫');
    expect(formatExactVnd(47001)).toBe('47.001 ₫');
  });
  it('derives the result state from separate fulfillment and payment states', () => {
    expect(checkoutOutcome({ fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID' })).toBe('pending');
    expect(checkoutOutcome({ fulfillmentStatus: 'CONFIRMED', paymentStatus: 'PAID' })).toBe('paid');
    expect(checkoutOutcome({ fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'REVIEW_REQUIRED' })).toBe('review');
    expect(checkoutOutcome({ fulfillmentStatus: 'EXPIRED', paymentStatus: 'UNPAID' })).toBe('failed');
    expect(checkoutOutcome({ fulfillmentStatus: 'CANCELLED', paymentStatus: 'UNPAID' })).toBe('failed');
  });
  it('reuses one idempotency key per intentional action', () => {
    expect(idempotencyKey('order:1')).toBe(idempotencyKey('order:1'));
    expect(idempotencyKey('order:1')).not.toBe(idempotencyKey('order:2'));
  });
  it('has a Vietnamese message for every contract error code and status', () => {
    for (const code of ['CHECKOUT_QUOTE_STALE', 'INSUFFICIENT_SELLABLE_STOCK', 'ZERO_TOTAL_NOT_PAYABLE', 'ORDER_NOT_CANCELLABLE',
      'PAYMENT_REVIEW_REQUIRED', 'ORDER_VERSION_CONFLICT', 'EMPTY_CHECKOUT_CART', 'CHECKOUT_ITEM_UNAVAILABLE', 'IDEMPOTENCY_KEY_CONFLICT'])
      expect(checkoutErrorMessage(409, code)).not.toBe(checkoutErrorMessage(409));
    expect(checkoutErrorMessage(503)).toMatch(/chưa sẵn sàng nhận thanh toán/);
    expect(checkoutErrorMessage(null)).toMatch(/Chưa xác nhận được kết quả/);
  });
});

describe('mock source (contract-shaped)', () => {
  it('quotes the cart lines with contract fields, five-minute expiry and no discount by default', async () => {
    const quote = await mock().createQuote('fixture-store', cart(line(601, 2, 21000.5), line(602, 1, 26000)));
    expect(Object.keys(quote).sort()).toEqual(['cartVersion', 'currency', 'expiresAt', 'items', 'quoteId', 'quotedAt', 'savings', 'subtotal', 'totalAmount']);
    expect(Object.keys(quote.items[0]).sort()).toEqual(['discountAmount', 'lineTotal', 'name', 'productId', 'quantity', 'unitPrice']);
    expect(quote).toMatchObject({ cartVersion: '7', currency: 'VND', subtotal: 68001, savings: 0, totalAmount: 68001, expiresAt: '2026-12-01T03:05:00.000Z' });
    expect(typeof quote.quoteId).toBe('string');
  });
  it('rejects an empty cart and unavailable lines like the backend', async () => {
    await expect(mock().createQuote('s', cart())).rejects.toMatchObject({ status: 409, code: 'EMPTY_CHECKOUT_CART' });
    await expect(mock().createQuote('s', cart(line(1, 1, 10, 'OUT_OF_STOCK')))).rejects.toMatchObject({ code: 'CHECKOUT_ITEM_UNAVAILABLE' });
  });
  it('creates a pending order and transfer instructions with a placeholder account only', async () => {
    const source = mock();
    const quote = await source.createQuote('s', cart(line(601, 1, 21000.5)));
    const order = await source.createOrder('s', quote.quoteId, 'k1');
    expect(order).toMatchObject({ fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID', totalAmount: 21000.5, paidAmount: 0, version: '1' });
    const payment = await source.createPaymentAttempt('s', order.orderId, 'k2');
    expect(payment).toMatchObject({ ...MOCK_BANK, amount: 21000.5, attemptStatus: 'PENDING', paymentStatus: 'UNPAID' });
    expect(payment.accountNumber).toBe('0000000000');
    source.simulate(order.orderId, 'paid');
    expect(await source.getOrder('s', order.orderId)).toMatchObject({ fulfillmentStatus: 'CONFIRMED', paymentStatus: 'PAID', paidAmount: 21000.5 });
  });
  it('simulates each error scenario with the contract codes', async () => {
    const stale = mock('quote-stale');
    const first = await stale.createQuote('s', cart(line(1, 1, 10)));
    await expect(stale.createOrder('s', first.quoteId, 'k')).rejects.toMatchObject({ code: 'CHECKOUT_QUOTE_STALE' });
    const second = await stale.createQuote('s', cart(line(1, 1, 10)));
    await expect(stale.createOrder('s', second.quoteId, 'k2')).resolves.toMatchObject({ fulfillmentStatus: 'PENDING_PAYMENT' });
    const stock = mock('out-of-stock');
    const quote = await stock.createQuote('s', cart(line(1, 1, 10)));
    await expect(stock.createOrder('s', quote.quoteId, 'k')).rejects.toMatchObject({ code: 'INSUFFICIENT_SELLABLE_STOCK' });
    const unavailable = mock('payment-unavailable');
    const order = await unavailable.createOrder('s', (await unavailable.createQuote('s', cart(line(1, 1, 10)))).quoteId, 'k');
    await expect(unavailable.createPaymentAttempt('s', order.orderId, 'k')).rejects.toMatchObject({ status: 503 });
  });
  it('shows a discount only in the discount fixture, taken from the quote', async () => {
    const quote = await mock('discount').createQuote('s', cart(line(1, 2, 10000), line(2, 1, 5000)));
    expect(quote).toMatchObject({ subtotal: 25000, savings: 1000, totalAmount: 24000 });
    expect(checkoutTotals(quote).discount).toBe(1000);
  });
  it('cancels only an unpaid pending order', async () => {
    const source = mock();
    const order = await source.createOrder('s', (await source.createQuote('s', cart(line(1, 1, 10)))).quoteId, 'k');
    expect(await source.cancelOrder('s', order.orderId, 'c')).toMatchObject({ fulfillmentStatus: 'CANCELLED' });
    await expect(source.cancelOrder('s', order.orderId, 'c2')).rejects.toMatchObject({ code: 'ORDER_NOT_CANCELLABLE' });
  });
});

describe('api source (real endpoints)', () => {
  const recorder = (respond: (path: string) => Response) => {
    const calls: { path: string; init: RequestInit }[] = [];
    return { calls, source: createApiCheckoutSource(async (path, init = {}) => { calls.push({ path, init }); return respond(path); }) };
  };
  it('sends only quoteId with an Idempotency-Key and keeps int64 ids as strings', async () => {
    const { calls, source } = recorder(() => new Response('{"orderId":9007199254740993,"fulfillmentStatus":"PENDING_PAYMENT","paymentStatus":"UNPAID","version":1,"items":[]}', { status: 201 }));
    const order = await source.createOrder('fixture-store', '123', 'key-1');
    expect(calls[0].path).toBe('/api/storefront/fixture-store/checkout/orders');
    expect(calls[0].init.method).toBe('POST');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ quoteId: 123 });
    expect((calls[0].init.headers as Record<string, string>)['Idempotency-Key']).toBe('key-1');
    expect(order.orderId).toBe('9007199254740993');
    expect(order.version).toBe('1');
  });
  it('maps a 409 code and a network failure to CheckoutError', async () => {
    const { source } = recorder(() => Response.json({ error: 'Price changed', code: 'CHECKOUT_QUOTE_STALE' }, { status: 409 }));
    await expect(source.createOrder('s', '1', 'k')).rejects.toMatchObject({ status: 409, code: 'CHECKOUT_QUOTE_STALE' });
    const failing = createApiCheckoutSource(async () => { throw new TypeError('offline'); });
    const error = await failing.getOrder('s', '1').catch(e => e);
    expect(error).toBeInstanceOf(CheckoutError);
    expect(error.status).toBeNull();
  });
  it('uses the contract paths for quote, payment, attempt and cancel', async () => {
    const { calls, source } = recorder(() => Response.json({}));
    await source.createQuote('s', cart(line(1, 1, 10)));
    await source.getPayment('s', '5');
    await source.createPaymentAttempt('s', '5', 'a');
    await source.cancelOrder('s', '5', 'c');
    expect(calls.map(call => `${call.init.method ?? 'GET'} ${call.path}`)).toEqual([
      'POST /api/storefront/s/checkout/quotes', 'GET /api/storefront/s/checkout/orders/5/payment',
      'POST /api/storefront/s/checkout/orders/5/payment-attempts', 'POST /api/storefront/s/checkout/orders/5/cancel',
    ]);
    expect(calls[0].init.body).toBeUndefined();
  });
});
