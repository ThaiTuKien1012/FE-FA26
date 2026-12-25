import type { OrderSummary, PaymentView } from './customer.types';

export function isQuoteExpired(expiresAt: string, now = Date.now()): boolean {
  return !(Date.parse(expiresAt) > now);
}

export function canCancelOrder(order: Pick<OrderSummary, 'fulfillmentStatus' | 'paymentStatus' | 'expiresAt'>, now = Date.now()): boolean {
  return order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID'
    && !isQuoteExpired(order.expiresAt, now);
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
