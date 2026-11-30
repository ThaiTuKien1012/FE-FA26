import { authService } from '../../../services/authService';
import type { CartView } from '../customer.types';
import { CHECKOUT_DATA_SOURCE, type CheckoutDataSource } from './checkout.config';
import type { AttemptStatus, CheckoutQuote, FulfillmentStatus, OrderView, PaymentStatus, PaymentView } from './checkout.types';

/** An F12 error: HTTP status (null = no response) and the contract `code` when present. */
export class CheckoutError extends Error {
  constructor(readonly status: number | null, readonly code?: string) {
    super(checkoutErrorMessage(status, code));
  }
}

/** One place for every customer-facing checkout error message. */
export function checkoutErrorMessage(status: number | null, code?: string): string {
  switch (code) {
    case 'CHECKOUT_QUOTE_STALE': return 'Giỏ hàng hoặc giá đã thay đổi. Hãy xem báo giá mới rồi xác nhận lại.';
    case 'INSUFFICIENT_SELLABLE_STOCK': return 'Một số sản phẩm không còn đủ hàng. Hãy quay lại giỏ hàng để điều chỉnh.';
    case 'CHECKOUT_ITEM_UNAVAILABLE': return 'Giỏ hàng có sản phẩm hết hàng hoặc không còn bán. Hãy điều chỉnh giỏ hàng trước khi thanh toán.';
    case 'EMPTY_CHECKOUT_CART': return 'Giỏ hàng đang trống nên chưa thể thanh toán.';
    case 'ZERO_TOTAL_NOT_PAYABLE': return 'Đơn hàng 0 ₫ không thể thanh toán bằng chuyển khoản.';
    case 'ORDER_NOT_CANCELLABLE': return 'Đơn hàng này không thể huỷ nữa.';
    case 'PAYMENT_REVIEW_REQUIRED': return 'Thanh toán đang chờ cửa hàng kiểm tra. Vui lòng không chuyển khoản lại.';
    case 'ORDER_VERSION_CONFLICT': return 'Đơn hàng vừa thay đổi. Hãy tải lại đơn hàng.';
    case 'IDEMPOTENCY_KEY_CONFLICT': return 'Yêu cầu bị trùng. Hãy tải lại trang trước khi thử lại.';
  }
  switch (status) {
    case null: return 'Chưa xác nhận được kết quả. Hãy kiểm tra đơn hàng trước khi thử lại.';
    case 400: return 'Yêu cầu chưa hợp lệ.';
    case 401: return 'Vui lòng đăng nhập để thanh toán.';
    case 403: return 'Tài khoản này không thể thanh toán.';
    case 404: return 'Không tìm thấy đơn hàng.';
    case 409: return 'Không thể thực hiện yêu cầu. Hãy tải lại và thử lại.';
    case 503: return 'Cửa hàng chưa sẵn sàng nhận thanh toán chuyển khoản. Vui lòng thử lại sau.';
    default: return 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.';
  }
}

/** Subtotal, discount and total exactly as the quote/order gives them; the discount is shown only when the server returns one. */
export function checkoutTotals(value: Pick<CheckoutQuote, 'subtotal' | 'savings' | 'totalAmount'>) {
  return { subtotal: value.subtotal, discount: value.savings > 0 ? value.savings : null, total: value.totalAmount };
}

/** Transfer amounts keep the exact server decimal (handoff: do not round the amount the customer must transfer). */
export function formatExactVnd(value: number): string {
  return new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value) + ' ₫';
}

export const FULFILLMENT_LABELS: Record<FulfillmentStatus, string> = {
  PENDING_PAYMENT: 'Chờ thanh toán', CONFIRMED: 'Đã xác nhận', PREPARING: 'Đang chuẩn bị', READY: 'Sẵn sàng nhận hàng',
  COMPLETED: 'Hoàn tất', CANCELLED: 'Đã huỷ', EXPIRED: 'Đã hết hạn',
};
export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  UNPAID: 'Chưa thanh toán', PAID: 'Đã thanh toán', REVIEW_REQUIRED: 'Đang chờ cửa hàng kiểm tra',
  PARTIALLY_REFUNDED: 'Đã hoàn tiền một phần', REFUNDED: 'Đã hoàn tiền',
};

export type CheckoutOutcome = 'pending' | 'paid' | 'review' | 'failed';
/** The result page state from the separate fulfillment and payment states (a redirect is never proof of payment). */
export function checkoutOutcome(order: Pick<OrderView, 'fulfillmentStatus' | 'paymentStatus'>): CheckoutOutcome {
  if (order.paymentStatus === 'PAID' || order.paymentStatus === 'PARTIALLY_REFUNDED' || order.paymentStatus === 'REFUNDED') return 'paid';
  if (order.paymentStatus === 'REVIEW_REQUIRED') return 'review';
  if (order.fulfillmentStatus === 'CANCELLED' || order.fulfillmentStatus === 'EXPIRED') return 'failed';
  return 'pending';
}

/** One idempotency key per intentional action, reused for transport retries of the same action. */
const keys = new Map<string, string>();
export function idempotencyKey(action: string): string {
  let key = keys.get(action);
  if (!key) { key = crypto.randomUUID(); keys.set(action, key); }
  return key;
}

export interface CheckoutSource {
  readonly kind: CheckoutDataSource;
  /** The mock builds the quote from the current F10 cart; the API reads the cart on the server. */
  createQuote(slug: string, cart: CartView, signal?: AbortSignal): Promise<CheckoutQuote>;
  createOrder(slug: string, quoteId: string, key: string): Promise<OrderView>;
  getOrder(slug: string, orderId: string, signal?: AbortSignal): Promise<OrderView>;
  getPayment(slug: string, orderId: string, signal?: AbortSignal): Promise<PaymentView>;
  createPaymentAttempt(slug: string, orderId: string, key: string): Promise<PaymentView>;
  cancelOrder(slug: string, orderId: string, key: string): Promise<OrderView>;
}

// ---------------------------------------------------------------- api: the real F12 endpoints

type Transport = (url: string, init?: RequestInit) => Promise<Response>;
const LONG_FIELDS = new Set(['quoteId', 'cartVersion', 'orderId', 'version']);

function readCheckoutJson(body: string): unknown {
  const parse = JSON.parse as (source: string, reviver: (key: string, value: unknown, context?: { source?: string }) => unknown) => unknown;
  return parse(body, (key, value, context) => {
    if (!LONG_FIELDS.has(key) || value === null) return value;
    const source = context?.source ?? (Number.isSafeInteger(value) ? String(value) : '');
    if (typeof value !== 'number' || !/^\d{1,19}$/.test(source)) throw new Error('Checkout int64 cannot be represented safely');
    return source;
  });
}

export function createApiCheckoutSource(transport: Transport = (path, init) => authService.request(path, init)): CheckoutSource {
  const base = (slug: string) => `/api/storefront/${encodeURIComponent(slug)}/checkout`;
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try { response = await transport(path, init); }
    catch (error) { if (init.signal?.aborted) throw error; throw new CheckoutError(null); }
    const text = await response.text();
    if (!response.ok) {
      let code: string | undefined;
      try { const body = JSON.parse(text); if (typeof body?.code === 'string') code = body.code; } catch { /* keep the status */ }
      throw new CheckoutError(response.status, code);
    }
    try { return readCheckoutJson(text) as T; } catch { throw new CheckoutError(502); }
  }
  const post = <T>(path: string, key?: string, body?: object) => call<T>(path, {
    method: 'POST',
    headers: { ...(key ? { 'Idempotency-Key': key } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    kind: 'api',
    createQuote: (slug, _cart, signal) => call<CheckoutQuote>(`${base(slug)}/quotes`, { method: 'POST', signal }),
    // Only the quote id is sent: never a Store, customer, amount, price or status (contract).
    createOrder: (slug, quoteId, key) => post<OrderView>(`${base(slug)}/orders`, key, { quoteId: Number(quoteId) }),
    getOrder: (slug, orderId, signal) => call<OrderView>(`${base(slug)}/orders/${encodeURIComponent(orderId)}`, { signal }),
    getPayment: (slug, orderId, signal) => call<PaymentView>(`${base(slug)}/orders/${encodeURIComponent(orderId)}/payment`, { signal }),
    createPaymentAttempt: (slug, orderId, key) => post<PaymentView>(`${base(slug)}/orders/${encodeURIComponent(orderId)}/payment-attempts`, key),
    cancelOrder: (slug, orderId, key) => post<OrderView>(`${base(slug)}/orders/${encodeURIComponent(orderId)}/cancel`, key),
  };
}

// ---------------------------------------------------------------- mock: contract-shaped fixtures, no payment service

/** Scenarios a tester or a browser test can select with `?mockCheckout=` (mock mode only). */
export type MockScenario = 'default' | 'discount' | 'quote-stale' | 'out-of-stock' | 'payment-unavailable';
export const MOCK_SCENARIOS: readonly MockScenario[] = ['default', 'discount', 'quote-stale', 'out-of-stock', 'payment-unavailable'];

/** Placeholder receiving account: not a real bank or account. */
export const MOCK_BANK = { bankCode: 'NGAN-HANG-MAU', accountNumber: '0000000000', accountName: 'TAI KHOAN MAU - KHONG CHUYEN TIEN' } as const;

type MockState = { nextId: number; orders: Record<string, OrderView>; payments: Record<string, PaymentView>; staleServed: string[]; paymentUnavailable?: string[] };
const STORAGE_KEY = 'paspm-checkout-mock-v1';

export function createMockCheckoutSource(options: { scenario?: MockScenario; now?: () => Date; storage?: Pick<Storage, 'getItem' | 'setItem'> | null } = {}): CheckoutSource & {
  simulate(orderId: string, outcome: 'paid' | 'review' | 'expired'): void;
} {
  const scenario = options.scenario ?? 'default';
  const now = options.now ?? (() => new Date());
  const storage = options.storage === undefined ? (typeof sessionStorage === 'undefined' ? null : sessionStorage) : options.storage;
  let memory: MockState = { nextId: 9001, orders: {}, payments: {}, staleServed: [] };
  const load = (): MockState => {
    try { const raw = storage?.getItem(STORAGE_KEY); if (raw) return JSON.parse(raw); } catch { /* use memory */ }
    return memory;
  };
  const save = (next: MockState) => { memory = next; try { storage?.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* memory only */ } };
  // Read-through: every operation reloads the shared session state, so all mock instances (scenarios) see the same orders.
  let state = load();
  const fresh = () => { state = load(); };
  const later = (minutes: number) => new Date(now().getTime() + minutes * 60000).toISOString();
  const delay = () => new Promise(resolve => setTimeout(resolve, 150));
  const quotes = new Map<string, CheckoutQuote>();
  const found = <T>(value: T | undefined): T => { if (!value) throw new CheckoutError(404); return value; };

  return {
    kind: 'mock',
    async createQuote(_slug, cart) {
      fresh();
      await delay();
      if (!cart.items.length) throw new CheckoutError(409, 'EMPTY_CHECKOUT_CART');
      if (cart.items.some(line => line.state !== 'AVAILABLE' || line.unitPrice === null)) throw new CheckoutError(409, 'CHECKOUT_ITEM_UNAVAILABLE');
      const items = cart.items.map((line, index) => {
        const gross = Math.round(line.unitPrice! * line.quantity * 100) / 100;
        // The 'discount' scenario shows how a server discount is rendered; it is fixture data, not a business rule.
        const discountAmount = scenario === 'discount' && index === 0 ? Math.round(gross * 5) / 100 : 0;
        return { productId: line.productId, name: line.name ?? `Sản phẩm #${line.productId}`, quantity: line.quantity,
          unitPrice: line.unitPrice!, discountAmount, lineTotal: Math.round((gross - discountAmount) * 100) / 100 };
      });
      const subtotal = Math.round(items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) * 100) / 100;
      const savings = Math.round(items.reduce((sum, item) => sum + item.discountAmount, 0) * 100) / 100;
      if (subtotal - savings <= 0) throw new CheckoutError(409, 'ZERO_TOTAL_NOT_PAYABLE');
      const quote: CheckoutQuote = { quoteId: String(state.nextId++), cartVersion: cart.version, currency: 'VND', quotedAt: now().toISOString(),
        expiresAt: later(5), items, subtotal, savings, totalAmount: Math.round((subtotal - savings) * 100) / 100 };
      save(state); quotes.set(quote.quoteId, quote);
      return quote;
    },
    async createOrder(_slug, quoteId) {
      fresh();
      await delay();
      const quote = found(quotes.get(quoteId));
      if (scenario === 'out-of-stock') throw new CheckoutError(409, 'INSUFFICIENT_SELLABLE_STOCK');
      // The first order of a 'quote-stale' session fails as if the cart or a price changed; a new, confirmed quote succeeds.
      if (scenario === 'quote-stale' && !state.staleServed.includes('first')) { state.staleServed.push('first'); save(state); throw new CheckoutError(409, 'CHECKOUT_QUOTE_STALE'); }
      if (new Date(quote.expiresAt) <= now()) throw new CheckoutError(409, 'CHECKOUT_QUOTE_STALE');
      const order: OrderView = { orderId: String(state.nextId++), fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID', currency: 'VND',
        subtotal: quote.subtotal, savings: quote.savings, totalAmount: quote.totalAmount, paidAmount: 0, createdAt: now().toISOString(),
        expiresAt: later(15), version: '1', items: quote.items };
      state.orders[order.orderId] = order; quotes.delete(quoteId);
      if (scenario === 'payment-unavailable') state.paymentUnavailable = [...(state.paymentUnavailable ?? []), order.orderId];
      save(state);
      return order;
    },
    async getOrder(_slug, orderId) { fresh(); await delay(); return found(state.orders[orderId]); },
    async getPayment(_slug, orderId) {
      fresh(); await delay();
      found(state.orders[orderId]);
      // Without an attempt there are no transfer instructions; an unavailable Store payment account is 503 (contract).
      if (!state.payments[orderId] && state.paymentUnavailable?.includes(orderId)) throw new CheckoutError(503);
      return found(state.payments[orderId]);
    },
    async createPaymentAttempt(_slug, orderId) {
      fresh();
      await delay();
      const order = found(state.orders[orderId]);
      if (state.paymentUnavailable?.includes(orderId)) throw new CheckoutError(503);
      if (order.paymentStatus === 'REVIEW_REQUIRED') throw new CheckoutError(409, 'PAYMENT_REVIEW_REQUIRED');
      const reference = `PASPM${orderId.padStart(8, '0')}`;
      const payment: PaymentView = { orderId, paymentStatus: order.paymentStatus, attemptStatus: 'PENDING', ...MOCK_BANK,
        amount: order.totalAmount, transferReference: reference, transferDescription: `${reference} THANH TOAN DON ${orderId}`,
        createdAt: now().toISOString(), expiresAt: order.expiresAt };
      state.payments[orderId] = payment; save(state);
      return payment;
    },
    async cancelOrder(_slug, orderId) {
      fresh();
      await delay();
      const order = found(state.orders[orderId]);
      if (order.fulfillmentStatus !== 'PENDING_PAYMENT' || order.paymentStatus !== 'UNPAID') throw new CheckoutError(409, 'ORDER_NOT_CANCELLABLE');
      state.orders[orderId] = { ...order, fulfillmentStatus: 'CANCELLED', version: String(Number(order.version) + 1) };
      if (state.payments[orderId]) state.payments[orderId] = { ...state.payments[orderId], attemptStatus: 'EXPIRED' };
      save(state);
      return state.orders[orderId];
    },
    /** Mock only: what a verified SePay callback (or its absence) would do to the order. Never called in 'api' mode. */
    simulate(orderId, outcome) {
      fresh();
      const order = found(state.orders[orderId]);
      const change: Record<typeof outcome, [FulfillmentStatus, PaymentStatus, AttemptStatus, number]> = {
        paid: ['CONFIRMED', 'PAID', 'PAID', order.totalAmount],
        review: ['PENDING_PAYMENT', 'REVIEW_REQUIRED', 'MANUAL_REVIEW', 0],
        expired: ['EXPIRED', 'UNPAID', 'EXPIRED', 0],
      };
      const [fulfillmentStatus, paymentStatus, attemptStatus, paidAmount] = change[outcome];
      state.orders[orderId] = { ...order, fulfillmentStatus, paymentStatus, paidAmount, version: String(Number(order.version) + 1) };
      if (state.payments[orderId]) state.payments[orderId] = { ...state.payments[orderId], paymentStatus, attemptStatus };
      save(state);
    },
  };
}

/** The source chosen by the single setting. In mock mode `?mockCheckout=<scenario>` selects a fixture scenario. */
export type MockCheckoutSource = ReturnType<typeof createMockCheckoutSource>;
const sources = new Map<string, CheckoutSource | MockCheckoutSource>();
export function checkoutSource(kind: CheckoutDataSource = CHECKOUT_DATA_SOURCE, search = typeof location === 'undefined' ? '' : location.search): CheckoutSource | MockCheckoutSource {
  const requested = new URLSearchParams(search).get('mockCheckout') as MockScenario | null;
  const scenario: MockScenario = requested && MOCK_SCENARIOS.includes(requested) ? requested : 'default';
  const cacheKey = kind === 'api' ? 'api' : 'mock:' + scenario;
  let source = sources.get(cacheKey);
  if (!source) { source = kind === 'api' ? createApiCheckoutSource() : createMockCheckoutSource({ scenario }); sources.set(cacheKey, source); }
  return source;
}
export const isMockSource = (source: CheckoutSource): source is MockCheckoutSource => source.kind === 'mock';
