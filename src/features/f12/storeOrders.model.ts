import { customerOrderId } from '../customer/customerRoutes';
import type { SystemRole } from '../../types/users';

export const storeOrderPageSize = 20;

export function storeOrdersLocation(search: string) {
  const params = new URLSearchParams(search);
  const rawPage = params.get('page') ?? '0';
  const page = Number(rawPage);
  const maxPage = Math.floor(2_147_483_647 / storeOrderPageSize);
  return { page: /^\d+$/.test(rawPage) && page <= maxPage ? page : 0, orderId: customerOrderId(params.get('order')) };
}

export function storeOrdersPath(page: number, orderId: string | null = null) {
  const params = new URLSearchParams();
  if (page > 0) params.set('page', String(page));
  if (orderId) params.set('order', orderId);
  return params.size ? '/store/orders?' + params : '/store/orders';
}

type NextStatus = 'PREPARING' | 'READY' | 'COMPLETED';

export function nextOrderStatus(role: SystemRole, status: string, paymentStatus?: string): NextStatus | null {
  if (role !== 'Store Admin' && role !== 'Merchandiser') return null;
  if (status === 'PENDING_PAYMENT') return role === 'Store Admin' && paymentStatus === 'UNPAID' ? 'COMPLETED' : null;
  if (status === 'CONFIRMED') return 'PREPARING';
  if (status === 'PREPARING') return 'READY';
  return status === 'READY' && role === 'Store Admin' ? 'COMPLETED' : null;
}

export type StatusUpdate = { orderId: string; version: string; status: NextStatus; key: string };

export function statusUpdate(previous: StatusUpdate | null, orderId: string, version: string, status: NextStatus,
    generateKey: () => string = () => crypto.randomUUID()): StatusUpdate {
  if (previous?.orderId === orderId && previous.version === version && previous.status === status) return previous;
  return { orderId, version, status, key: generateKey() };
}
