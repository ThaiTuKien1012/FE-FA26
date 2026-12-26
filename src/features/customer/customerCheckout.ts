import type { CartView, OrderSummary, PaymentMethod, PaymentView } from './customer.types';

export function isQuoteExpired(expiresAt: string, now = Date.now()): boolean {
  return !(Date.parse(expiresAt) > now);
}

export function canCancelOrder(order: Pick<OrderSummary, 'fulfillmentStatus' | 'paymentStatus' | 'expiresAt'>, now = Date.now()): boolean {
  return order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID'
    && !isQuoteExpired(order.expiresAt, now);
}

export const checkoutPaymentLabels: Record<PaymentMethod, string> = {
  PAY_AT_PICKUP: 'Pay at pickup',
  SEPAY_TRANSFER: 'Bank transfer via SePay',
};

export function cartCheckoutBlocker(cart: CartView | null | undefined, needsReload: boolean): string | undefined {
  if (needsReload) return 'Refresh the cart to check the latest prices and availability.';
  if (!cart) return 'Your cart must load before you can check out.';
  if (!cart.items.length) return 'Add a product to start checkout.';
  const unavailable = cart.items.filter(line => line.state !== 'AVAILABLE');
  if (unavailable.length) {
    const [first] = unavailable;
    if (unavailable.length === 1 && first.name) {
      const reason = first.state === 'OUT_OF_STOCK' ? 'out of stock' : 'no longer available';
      return `${first.name} is ${reason}. Review or remove it to continue.`;
    }
    return `Review or remove the ${unavailable.length} unavailable items before checkout.`;
  }
  if (cart.subtotal == null) return 'One or more items have no current price. Review your items before checkout.';
  if (cart.subtotal <= 0) return 'The cart needs a payable total before checkout.';
}

export type TransferState = 'paid' | 'review' | 'closed' | 'expired' | 'waiting' | 'unavailable';

export function transferState(payment: PaymentView | null,
  order: Pick<OrderSummary, 'paymentStatus' | 'fulfillmentStatus' | 'expiresAt'>, now = Date.now()): TransferState {
  const status = payment?.paymentStatus ?? order.paymentStatus;
  const fulfillment = payment?.fulfillmentStatus ?? order.fulfillmentStatus;
  if (status === 'PAID' || order.paymentStatus === 'PAID') return 'paid';
  if (status === 'REVIEW_REQUIRED' || order.paymentStatus === 'REVIEW_REQUIRED' || payment?.attemptStatus === 'MANUAL_REVIEW') return 'review';
  if (status !== 'UNPAID' || (fulfillment !== 'PENDING_PAYMENT' && fulfillment !== 'EXPIRED')) return 'closed';
  if (fulfillment === 'EXPIRED' || order.fulfillmentStatus === 'EXPIRED' || payment?.attemptStatus === 'EXPIRED' || isQuoteExpired(payment?.expiresAt ?? order.expiresAt, now)) return 'expired';
  if (order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID' && payment?.attemptStatus === 'PENDING' && payment.bankCode && payment.accountNumber && payment.transferDescription
    && payment.amount != null && Number.isSafeInteger(payment.amount) && payment.amount > 0) return 'waiting';
  return 'unavailable';
}
