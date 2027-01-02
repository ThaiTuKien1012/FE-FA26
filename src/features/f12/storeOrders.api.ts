import { authService } from '../../services/authService';
import { readInt64Json } from '../customer/customer.api';
import { customerOrderId } from '../customer/customerRoutes';
import type { OrderDetail, OrderSummary } from '../customer/customer.types';
import type { StatusUpdate, StoreOrderStatus } from './storeOrders.model';

class StoreOrderError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super('Store order request failed');
  }
}

async function readOrderResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new StoreOrderError(response.status, typeof body?.code === 'string' ? body.code : undefined);
  }
  return readInt64Json(await response.text()) as T;
}

const ordersPath = '/api/store/orders';

export function createStoreOrdersApi(request: (url: string, init?: RequestInit) => Promise<Response>) {
  return {
    async list(page: number, pageSize: number, signal?: AbortSignal, status?: StoreOrderStatus) {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (status) query.set('status', status);
      const orders = await readOrderResponse<OrderSummary[]>(await request(ordersPath + '?' + query, { signal }));
      if (!Array.isArray(orders)) throw new StoreOrderError(502);
      return orders;
    },
    async detail(orderId: string, signal?: AbortSignal) {
      return readOrderResponse<OrderDetail>(await request(ordersPath + '/' + encodeURIComponent(orderId), { signal }));
    },
    async advance({ orderId, version, status, key, reason, note }: StatusUpdate) {
      if (version !== '0' && !customerOrderId(version)) throw new StoreOrderError(400);
      return readOrderResponse<OrderDetail>(await request(ordersPath + '/' + encodeURIComponent(orderId) + '/status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        // Keep a JSON number as required by the Backend, without rounding Java Long values.
        body: `{"expectedVersion":${version},${JSON.stringify({ status, reason, note }).slice(1)}`,
      }));
    },
  };
}

export function storeOrderError(error: unknown): string {
  if (error instanceof StoreOrderError) {
    if (error.status === 401) return 'Sign in again to view Store orders.';
    if (error.status === 403) return 'Only a Store Admin can change order status. You can still view this order.';
    if (error.status === 404) return 'Order not found.';
    if (error.status === 409) {
      if (error.code === 'ORDER_VERSION_CONFLICT') return 'This order changed. Review its current status before trying again.';
      if (error.code === 'ORDER_STATUS_CONFLICT') return 'This order can no longer move to that status. It may have changed or its pickup hold expired. The current status has been reloaded.';
      if (error.code === 'INSUFFICIENT_SELLABLE_STOCK') return 'The reserved items are no longer available. Refresh the order before trying again.';
      if (error.code === 'PAYMENT_REVIEW_REQUIRED') return 'This order has a transfer attempt that needs review. It cannot be completed at pickup.';
      return 'The order update could not be applied. Review its current status.';
    }
  }
  return 'Could not reach Store orders. Try again.';
}

export function isStoreOrderForbidden(error: unknown): boolean {
  return error instanceof StoreOrderError && error.status === 403;
}

export function isStoreOrderConflict(error: unknown): boolean {
  return error instanceof StoreOrderError && error.status === 409;
}

export const storeOrdersApi = createStoreOrdersApi((url, init) => authService.request(url, init));
