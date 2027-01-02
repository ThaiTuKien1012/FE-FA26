import { isPlainKey, type Text, type Translate } from '../../i18n/translate';
import type { CartView, OrderEvent, OrderSummary, PaymentMethod, PaymentView } from './customer.types';

export function isQuoteExpired(expiresAt: string, now = Date.now()): boolean {
  return !(Date.parse(expiresAt) > now);
}

export function canCancelOrder(order: Pick<OrderSummary, 'fulfillmentStatus' | 'paymentStatus' | 'expiresAt'>, now = Date.now()): boolean {
  return order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID'
    && !isQuoteExpired(order.expiresAt, now);
}

/** A status code in words. A code this page does not know yet is shown as the server wrote it. */
export function statusText(t: Translate, status: string): string {
  const key = 'status.' + status;
  return isPlainKey(key) ? t(key) : status.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
}

export function cartCheckoutBlocker(cart: CartView | null | undefined, needsReload: boolean): Text | undefined {
  if (needsReload) return 'cart.blockRefresh';
  if (!cart) return 'cart.blockLoading';
  if (!cart.items.length) return 'cart.blockEmpty';
  const unavailable = cart.items.filter(line => line.state !== 'AVAILABLE');
  if (unavailable.length) {
    const [first] = unavailable;
    if (unavailable.length === 1 && first.name) {
      return { key: first.state === 'OUT_OF_STOCK' ? 'cart.blockOutOfStock' : 'cart.blockGone', params: { name: first.name } };
    }
    return { key: 'cart.blockUnavailable', params: { count: unavailable.length } };
  }
  if (cart.subtotal == null) return 'cart.blockNoPrice';
  if (cart.subtotal <= 0) return 'cart.blockNoTotal';
}

/** Why the store cancelled. Orders cancelled before reasons were kept, or by the customer, have none. */
export function cancellationOf(history: OrderEvent[] | undefined): { reason: NonNullable<OrderEvent['reason']>; note: string | null } | null {
  const event = history?.filter(item => item.status === 'CANCELLED').at(-1);
  return event?.reason ? { reason: event.reason, note: event.note?.trim() || null } : null;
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

export function firstOfferEnd(offers: ({ endsAt: string } | null | undefined)[]) {
  return offers.reduce((end, offer) => {
    const value = offer && Date.parse(offer.endsAt);
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(end, value) : end;
  }, Infinity);
}
