// F12 checkout types, matching the BE contract on origin/dev (PR #60 merged): docs/api/F12_CHECKOUT_PAYMENT_API.md,
// docs/frontend_handoff/F12_HANDOFF.md and the runtime OpenAPI schemas QuoteView, QuoteItem, OrderView, OrderItem,
// OrderSummary and PaymentView. int64 identifiers and versions are kept as decimal strings, like the F10 cart.
// Money is VND with 2 decimals on the wire.

export type QuoteItem = {
  productId: number;
  name: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  lineTotal: number;
};

/** `POST /api/storefront/{storeSlug}/checkout/quotes` → 201 (schema QuoteView). Valid for five minutes. */
export type CheckoutQuote = {
  quoteId: string;
  cartVersion: string;
  currency: 'VND';
  quotedAt: string;
  expiresAt: string;
  items: QuoteItem[];
  subtotal: number;
  savings: number;
  totalAmount: number;
};

export type OrderItem = QuoteItem;

export type FulfillmentStatus = 'PENDING_PAYMENT' | 'CONFIRMED' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
export type PaymentStatus = 'UNPAID' | 'PAID' | 'REVIEW_REQUIRED' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
export type AttemptStatus = 'PENDING' | 'PAID' | 'SUPERSEDED' | 'EXPIRED' | 'MANUAL_REVIEW';

/** `OrderView`: the immutable price/discount snapshot of an accepted quote. Fulfillment and payment are separate states. */
export type OrderView = {
  orderId: string;
  fulfillmentStatus: FulfillmentStatus;
  paymentStatus: PaymentStatus;
  currency: 'VND';
  subtotal: number;
  savings: number;
  totalAmount: number;
  paidAmount: number;
  createdAt: string;
  expiresAt: string;
  version: string;
  items: OrderItem[];
};

/** `OrderSummary` (customer order list; the runtime returns a plain array, see the PR's contract gaps). */
export type OrderSummary = Pick<OrderView, 'orderId' | 'fulfillmentStatus' | 'paymentStatus' | 'totalAmount' | 'createdAt' | 'expiresAt' | 'version'>;

/** `PaymentView`: the Store's configured receiving account and the exact transfer instructions of the current attempt. */
export type PaymentView = {
  orderId: string;
  paymentStatus: PaymentStatus;
  attemptStatus: AttemptStatus | null;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  amount: number;
  transferReference: string;
  transferDescription: string;
  createdAt: string;
  expiresAt: string;
};

/** 409 codes of the contract, plus the ones the backend code returns (listed as gaps in the PR). */
export type CheckoutErrorCode =
  | 'CHECKOUT_QUOTE_STALE' | 'INSUFFICIENT_SELLABLE_STOCK' | 'ZERO_TOTAL_NOT_PAYABLE' | 'ORDER_NOT_CANCELLABLE'
  | 'PAYMENT_REVIEW_REQUIRED' | 'ORDER_VERSION_CONFLICT' | 'EMPTY_CHECKOUT_CART' | 'CHECKOUT_ITEM_UNAVAILABLE'
  | 'IDEMPOTENCY_KEY_CONFLICT';
