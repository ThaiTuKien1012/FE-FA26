import { authService } from '../../services/authService';
import { translators, type Language } from '../../i18n/translate';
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

const vietnamTimeZone = 'Asia/Ho_Chi_Minh';
const dayMilliseconds = 24 * 60 * 60 * 1000;
const dateParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: vietnamTimeZone, day: '2-digit', month: '2-digit', year: 'numeric',
});
const tooltipParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: vietnamTimeZone, day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function formattedParts(formatter: Intl.DateTimeFormat, date: Date) {
  const values = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
  return values;
}

function calendarDay(date: Date) {
  const parts = formattedParts(dateParts, date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Staff pages and English write 25-12-2026; Vietnamese customer pages write 25/12/2026, as their other dates. */
const dateOf = (day: string, month: string, year: string, language: Language) => [day, month, year].join(language === 'vi' ? '/' : '-');

export function notificationDate(date: Date, language: Language = 'en') {
  const parts = formattedParts(dateParts, date);
  return dateOf(parts.day, parts.month, parts.year, language);
}

export function notificationTooltip(createdAt: string, language: Language = 'en') {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return createdAt;
  const parts = formattedParts(tooltipParts, date);
  return `${dateOf(parts.day, parts.month, parts.year, language)} ${parts.hour}:${parts.minute}`;
}

const dateToken = /\b(\d{4})-(\d{2})-(\d{2})\b/g;

export function notificationMessageParts(message: string, language: Language = 'en'): { text: string; date: boolean; key: number }[] {
  const matches = [...message.matchAll(dateToken)];
  if (!matches.length) return [{ text: message, date: false, key: 0 }];
  const parts: { text: string; date: boolean; key: number }[] = [];
  let cursor = 0;
  for (const match of matches) {
    const start = match.index ?? 0;
    if (start > cursor) parts.push({ text: message.slice(cursor, start), date: false, key: parts.length });
    const [, year, month, day] = match;
    const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    const valid = parsed.getUTCFullYear() === Number(year)
      && parsed.getUTCMonth() === Number(month) - 1 && parsed.getUTCDate() === Number(day);
    parts.push({
      text: valid ? dateOf(day, month, year, language) : match[0],
      date: valid,
      key: parts.length,
    });
    cursor = start + match[0].length;
  }
  if (cursor < message.length) parts.push({ text: message.slice(cursor), date: false, key: parts.length });
  return parts;
}

export function notificationTime(createdAt: string, now = new Date(), language: Language = 'en') {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return createdAt;
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60000);
  if (minutes < 1) return translators[language]('notice.justNow');
  const today = calendarDay(now);
  const previousDay = calendarDay(new Date(now.getTime() - dayMilliseconds));
  const createdDay = calendarDay(date);
  if (createdDay === previousDay) return translators[language]('notice.yesterday');
  if (createdDay !== today) return notificationDate(date, language);
  const relative = new Intl.RelativeTimeFormat(language);
  return minutes < 60 ? relative.format(-minutes, 'minute') : relative.format(-Math.floor(minutes / 60), 'hour');
}
