import { customerOrderId } from '../customer/customerRoutes';
import type { OrderEvent, PaymentMethod } from '../customer/customer.types';
import type { SystemRole } from '../../types/users';

export const storeOrderPageSize = 20;
export const storeOrderStatuses = ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED', 'EXPIRED'] as const;
export type StoreOrderStatus = typeof storeOrderStatuses[number];
export const storeOrderLabels: Record<StoreOrderStatus, string> = {
  PENDING_PAYMENT: 'New order', CONFIRMED: 'Confirmed', PREPARING: 'Preparing', READY: 'Ready',
  COMPLETED: 'Completed', CANCELLED: 'Cancelled', EXPIRED: 'Expired',
};
export const cancellationReasons: Record<string, string> = {
  PROBLEM: 'A problem at the store', OUT_OF_STOCK: 'Out of stock', CUSTOMER_REQUEST: 'Customer request', NOT_COLLECTED: 'Not collected', OTHER: 'Other',
};
const actors: Record<string, string> = { CUSTOMER: 'Customer', STORE: 'Store', SYSTEM: 'System' };
const inWords = (code: string) => code.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());

/** One line of the order history in the words of the rest of the page. An unknown code stays readable. */
export function historyText(event: OrderEvent) {
  return {
    status: event.status === 'PENDING_PAYMENT' ? 'Order placed' : storeOrderLabels[event.status as StoreOrderStatus] ?? inWords(event.status),
    actor: actors[event.actor] ?? inWords(event.actor),
    reason: event.reason ? cancellationReasons[event.reason] ?? inWords(event.reason) : null,
    note: event.note?.trim() || null,
  };
}

export function storeOrdersLocation(search: string) {
  const params = new URLSearchParams(search);
  const rawPage = params.get('page') ?? '0';
  const page = Number(rawPage);
  const maxPage = Math.floor(2_147_483_647 / storeOrderPageSize);
  return {
    page: /^\d+$/.test(rawPage) && page <= maxPage ? page : 0,
    orderId: customerOrderId(params.get('order')),
    status: storeOrderStatuses.find(status => status === params.get('status')),
  };
}

export function storeOrdersPath(page: number, orderId: string | null = null, status?: StoreOrderStatus) {
  const params = new URLSearchParams();
  if (page > 0) params.set('page', String(page));
  if (orderId) params.set('order', orderId);
  if (status) params.set('status', status);
  return params.size ? '/store/orders?' + params : '/store/orders';
}

export type NextStatus = 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';

// Backend DEC-20261219-01: only Store Admin changes order status; Merchandiser is read-only.
const unpaidActions: Record<string, NextStatus[]> = {
  PENDING_PAYMENT: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['COMPLETED', 'CANCELLED'],
};
const paidActions: Record<string, NextStatus[]> = {
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['COMPLETED', 'CANCELLED'],
};

/** The valid Store Admin actions for the order's current state, the forward step first. */
export function orderActions(role: SystemRole, status: string, paymentStatus?: string, method?: PaymentMethod): NextStatus[] {
  if (role !== 'Store Admin') return [];
  if (paymentStatus === 'UNPAID') {
    if (method === 'SEPAY_TRANSFER') return status === 'PENDING_PAYMENT' ? ['CANCELLED'] : [];
    return unpaidActions[status] ?? [];
  }
  if (paymentStatus === 'PAID') return paidActions[status] ?? [];
  return [];
}

export function nextOrderStatus(role: SystemRole, status: string, paymentStatus?: string, method?: PaymentMethod): NextStatus | null {
  return orderActions(role, status, paymentStatus, method).find(action => action !== 'CANCELLED') ?? null;
}

export function canCancelOrder(role: SystemRole, status: string, paymentStatus?: string, method?: PaymentMethod): boolean {
  return orderActions(role, status, paymentStatus, method).includes('CANCELLED');
}

export type Cancellation = { reason?: string; note?: string };
export type StatusUpdate = Cancellation & { orderId: string; version: string; status: NextStatus; key: string };

export function statusUpdate(previous: StatusUpdate | null, orderId: string, version: string, status: NextStatus,
    generateKey: () => string = () => crypto.randomUUID(), cancellation: Cancellation = {}): StatusUpdate {
  if (previous?.orderId === orderId && previous.version === version && previous.status === status
    && previous.reason === cancellation.reason && previous.note === cancellation.note) return previous;
  return { orderId, version, status, key: generateKey(), ...cancellation };
}
