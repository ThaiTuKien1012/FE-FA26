import { authService } from '../../services/authService';
import { readInt64Json } from '../customer/customer.api';

export interface NotificationItem {
  notificationId: string;
  type: string;
  title: string;
  message: string;
  entityType: string;
  entityId: string | null;
  storeId: number | null;
  storeSlug: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface InboxPage {
  items: NotificationItem[];
  page: number;
  pageSize: number;
  totalElements: number;
}

const root = '/api/notifications';
export const pageSize = 20;
const longFields = new Set(['notificationId', 'entityId']);
const positiveId = (id: unknown): id is string => typeof id === 'string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n;
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export class InboxError extends Error {
  constructor(readonly status?: number) { super('Unable to load notifications'); }
}

function item(value: unknown): value is NotificationItem {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return positiveId(row.notificationId) && (row.entityId === null || positiveId(row.entityId))
    && (row.storeId === null || (count(row.storeId) && row.storeId > 0 && row.storeId <= 2147483647))
    && (row.storeSlug === null || typeof row.storeSlug === 'string')
    && typeof row.isRead === 'boolean' && typeof row.type === 'string' && typeof row.entityType === 'string'
    && typeof row.title === 'string' && typeof row.message === 'string'
    && typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt));
}

export function createInbox(request = authService.request) {
  async function call(path: string, signal: AbortSignal, method = 'GET', passive = false) {
    const response = await request(root + path, { method, signal }, passive ? 'passive' : 'normal');
    if (!response.ok) throw new InboxError(response.status);
    const data = readInt64Json(await response.text(), longFields);
    if (!data || typeof data !== 'object') throw new InboxError();
    return data as Record<string, unknown>;
  }

  return {
    async list(page: number, unreadOnly: boolean, signal: AbortSignal, passive = false): Promise<InboxPage> {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), unreadOnly: String(unreadOnly) });
      const data = await call('?' + params, signal, 'GET', passive);
      const { items, totalElements } = data;
      if (data.page !== page || data.pageSize !== pageSize || !count(totalElements)
        || !Array.isArray(items) || items.length > pageSize || !items.every(item)
        || new Set(items.map(row => row.notificationId)).size !== items.length
        || (unreadOnly && items.some(row => row.isRead))) throw new InboxError();
      return { items, page, pageSize, totalElements };
    },
    async unread(signal: AbortSignal, passive = false) {
      const { unreadCount } = await call('/unread-count', signal, 'GET', passive);
      if (!count(unreadCount)) throw new InboxError();
      return unreadCount;
    },
    async read(id: string, signal: AbortSignal) {
      if (!positiveId(id)) throw new InboxError();
      const data = await call(`/${id}/read`, signal, 'PATCH');
      if (!item(data) || !data.isRead || data.notificationId !== id) throw new InboxError();
      return data;
    },
    async readAll(signal: AbortSignal) {
      const { updatedCount } = await call('/read-all', signal, 'PATCH');
      if (!count(updatedCount)) throw new InboxError();
      return updatedCount;
    },
  };
}

export const inbox = createInbox();
export const badgeText = (value: number) => value > 99 ? '99+' : value > 0 ? String(value) : '';

export function notificationTime(createdAt: string, now = new Date()) {
  const date = new Date(createdAt);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  if (date.toDateString() !== now.toDateString()) return date.toLocaleDateString('en-US', { dateStyle: 'medium' });
  const relative = new Intl.RelativeTimeFormat('en');
  return minutes < 60 ? relative.format(-minutes, 'minute') : relative.format(-Math.floor(minutes / 60), 'hour');
}
