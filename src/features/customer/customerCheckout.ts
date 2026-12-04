import type { OrderSummary } from './customer.types';

export function isQuoteExpired(expiresAt: string, now = Date.now()): boolean {
  return !(Date.parse(expiresAt) > now);
}

export function canCancelOrder(order: Pick<OrderSummary, 'fulfillmentStatus' | 'paymentStatus' | 'expiresAt'>, now = Date.now()): boolean {
  return order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID'
    && !isQuoteExpired(order.expiresAt, now);
}
