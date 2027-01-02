import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { authService, mapAuthUser } from '../../src/services/authService';
import { InboxPanel, NotificationBell } from '../../src/features/notifications/NotificationBell';
import { InboxController } from '../../src/features/notifications/inboxController';
import { notificationMessageParts, notificationTime, notificationTooltip, type NotificationItem } from '../../src/features/notifications/inbox';
import { notificationText } from '../../src/features/notifications/notificationText';
import * as provider from '../../src/i18n/LanguageProvider';
import { translators } from '../../src/i18n/translate';

const account = (roleCode: string) => mapAuthUser({
  userId: 1, roleCode, storeId: 2, emailVerified: true, status: 'ACTIVE', email: 'user@example.invalid',
});
const example: NotificationItem = {
  type: 'UNRECOGNIZED', title: 'Cửa hàng Bách Hóa', message: '<em>Đã thanh toán</em>',
  storeSlug: 'bach-hoa', storeId: 2, notificationId: '9223372036854775807', entityId: null,
  entityType: 'SOMETHING_NEW', isRead: false, createdAt: '2026-12-25T00:00:00Z',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('guests and session prompts have no bell, all authenticated roles have a single accessible trigger', () => {
  const render = () => renderToStaticMarkup(createElement(NotificationBell));
  const state = authService.getSnapshot();
  const snapshot = vi.spyOn(authService, 'getSnapshot');
  snapshot.mockReturnValue({ ...state, status: 'anonymous', user: null });
  expect(render()).toBe('');
  for (const role of ['END_CUSTOMER', 'SYSTEM_ADMIN', 'STORE_ADMIN', 'MERCHANDISER']) {
    const signedIn = { ...state, status: 'authenticated' as const, user: account(role) };
    snapshot.mockReturnValue(signedIn);
    expect(render().match(/aria-label="Notifications"/g)).toHaveLength(1);
    snapshot.mockReturnValue({ ...signedIn, attention: true });
    expect(render()).toBe('');
  }
});

it('renders untrusted plain text, loading, unknown events, pagination, empty and error states', () => {
  const controller = new InboxController();
  const state = controller.snapshot();
  const snapshot = vi.spyOn(controller, 'snapshot');
  const render = () => renderToStaticMarkup(createElement(InboxPanel, {
    controller, id: 'panel', user: account('END_CUSTOMER'), trigger: { current: null },
  }));
  expect(render()).toContain('Loading notifications');
  const data = { items: [example], page: 0, pageSize: 20, totalElements: 21 };
  snapshot.mockReturnValue({ ...state, data, count: 1 });
  const html = render();
  for (const label of ['Notifications', 'All', 'Unread', 'Mark all as read', 'Mark as read', 'Previous', 'Next',
    'Cửa hàng Bách Hóa', '&lt;em&gt;Đã thanh toán&lt;/em&gt;']) expect(html).toContain(label);
  for (const hidden of [example.notificationId, example.type, example.entityType, '<em>']) expect(html).not.toContain(hidden);
  const empty = { ...state, data: { ...data, items: [], totalElements: 0 }, count: 0 };
  snapshot.mockReturnValue(empty);
  expect(render()).toContain('No notifications yet');
  expect(render()).not.toContain('Previous');
  snapshot.mockReturnValue({ ...empty, unreadOnly: true });
  expect(render()).toContain('all caught up');
  snapshot.mockReturnValue({ ...state, loadError: true });
  expect(render()).toContain('Unable to load notifications');
  expect(render()).toContain('Try again');
});

it('keeps each date together and escapes notification text', () => {
  const controller = new InboxController();
  const state = controller.snapshot();
  const snapshot = vi.spyOn(controller, 'snapshot');
  const message = 'Due 2026-12-28 and 2028-02-29. Invalid 2027-02-29. <b>plain text</b>';
  snapshot.mockReturnValue({
    ...state,
    data: { items: [{ ...example, message }], page: 0, pageSize: 20, totalElements: 1 },
  });
  const html = renderToStaticMarkup(createElement(InboxPanel, {
    controller, id: 'panel', user: account('END_CUSTOMER'), trigger: { current: null },
  }));
  expect(html.match(/class="whitespace-nowrap"/g)).toHaveLength(2);
  expect(html).toContain('28-12-2026');
  expect(html).toContain('29-02-2028');
  expect(html).toContain('2027-02-29');
  expect(html).toContain('&lt;b&gt;plain text&lt;/b&gt;');
  expect(html).not.toContain('<b>plain text</b>');
});

it('renders old notification dates and tooltips in Vietnam time', () => {
  expect(notificationTime('2026-12-25T04:00:00Z', new Date('2026-12-28T05:00:00Z'))).toBe('25-12-2026');
  expect(notificationTooltip('2026-12-28T12:34:00Z')).toBe('28-12-2026 19:34');
});

it.each(['true', 'false'])('payment route and permissions follow the build flag %s', async flag => {
  vi.stubEnv('VITE_PASPM_BANK_TRANSFER', flag);
  const { notificationPath } = await import('../../src/features/notifications/notificationNavigation');
  const { ROLE_PERMISSIONS } = await import('../../src/services/authService');
  const event = { ...example, type: 'PAYMENT_RECONCILIATION_REQUIRED', entityType: 'RECONCILIATION_EVENT' };
  const admin = { ...account('SYSTEM_ADMIN'), ...ROLE_PERMISSIONS['System Admin'] };
  const store = { ...account('STORE_ADMIN'), ...ROLE_PERMISSIONS['Store Admin'] };
  expect(notificationPath({ ...event, storeId: null, storeSlug: null }, admin))
    .toBe(flag === 'true' ? '/payments/operations' : null);
  expect(notificationPath({ ...event, entityId: '7', storeId: null, storeSlug: null }, admin))
    .toBe(flag === 'true' ? '/payments/operations?eventId=7' : null);
  expect(notificationPath({ ...event, entityId: '7', storeId: null }, admin)).toBeNull();
  expect(notificationPath({ ...event, entityId: '9007199254740993' }, store))
    .toBe(flag === 'true' ? '/payments/operations?eventId=9007199254740993' : null);
  expect(notificationPath({ ...event, storeId: 7 }, store)).toBeNull();
});

const ordered = (type: string, title: string, message: string, extra: Partial<NotificationItem> = {}): NotificationItem =>
  ({ ...example, type, title, message, entityType: 'ORDER', entityId: '9007199254740993', ...extra });
const customerNotices = [
  ['ORDER_EXPIRED', 'Order expired', 'Đơn hàng đã hết hạn'],
  ['ORDER_CREATED', 'Order placed', 'Đã đặt hàng'], ['ORDER_PREPARING', 'Preparing your order', 'Đang chuẩn bị đơn hàng'],
  ['ORDER_READY', 'Ready for pickup', 'Sẵn sàng để nhận'], ['ORDER_COMPLETED', 'Order completed', 'Đơn hàng đã hoàn tất'],
  ['ORDER_CANCELLED', 'Order cancelled', 'Đơn hàng đã hủy'], ['PAYMENT_REQUIRED', 'Payment required', 'Cần thanh toán'],
  ['ORDER_PAYMENT_SUCCEEDED', 'Payment successful', 'Thanh toán thành công'],
] as const;

it.each(customerNotices)('%s is written in Vietnamese from its type and order number, and stays the server text in English', (type, title, vietnamese) => {
  const row = ordered(type, title, 'Server text #9007199254740993.');
  expect(notificationText(row, translators.en)).toEqual({ title, message: 'Server text #9007199254740993.' });
  const text = notificationText(row, translators.vi);
  expect(text.title).toBe(vietnamese);
  expect(text.message).toContain('#9007199254740993');
  expect(text.message).not.toContain('Server');
  expect(text.lang).toBeUndefined();
});

it('keeps the server text, marked as English, when Vietnamese words would be a guess', () => {
  const words = { title: 'New thing', message: 'Something happened.' };
  for (const row of [ordered('SOMETHING_NEW', words.title, words.message), ordered('ORDER_READY', words.title, words.message, { entityId: null }),
    ordered('ORDER_READY', words.title, words.message, { entityType: 'OTHER' }), ordered('STORE_ORDER_CREATED', words.title, words.message)]) {
    expect(notificationText(row, translators.vi)).toEqual({ ...words, lang: 'en' });
    expect(notificationText(row, translators.en)).toEqual(words);
  }
});

it('writes times and dates in the language of the page', () => {
  const now = new Date('2026-12-28T05:00:00Z');
  const vi = (value: string) => notificationTime(value, now, 'vi');
  expect(vi('2026-12-28T04:59:30Z')).toBe('Vừa xong');
  expect(vi('2026-12-28T04:55:00Z')).toBe('5 phút trước');
  expect(vi('2026-12-28T03:00:00Z')).toBe('2 giờ trước');
  expect(vi('2026-12-27T04:00:00Z')).toBe('Hôm qua');
  expect(vi('2026-12-25T04:00:00Z')).toBe('25/12/2026');
  expect(notificationTooltip('2026-12-28T12:34:00Z', 'vi')).toBe('28/12/2026 19:34');
  expect(notificationMessageParts('Hạn 2026-12-28.', 'vi').map(part => part.text).join('')).toBe('Hạn 28/12/2026.');
  expect(notificationTime('2026-12-28T04:55:00Z', now)).toBe('5 minutes ago');
});

it('the panel and the bell follow the language of a customer page; a staff page stays English', () => {
  vi.spyOn(provider.languageStore, 'get').mockReturnValue('vi');
  const controller = new InboxController();
  const state = controller.snapshot();
  const data = { items: [ordered('ORDER_READY', 'Ready for pickup', 'Order #9007199254740993 is ready for pickup.')], page: 0, pageSize: 20, totalElements: 21 };
  vi.spyOn(controller, 'snapshot').mockReturnValue({ ...state, data, count: 1, loadError: true, writeError: true });
  const page = (customer: boolean, role: string) => renderToStaticMarkup(createElement(provider.PageLanguage, { customer,
    children: createElement(InboxPanel, { controller, id: 'panel', user: account(role), trigger: { current: null } }) }));
  const vietnamese = page(true, 'END_CUSTOMER');
  expect(vietnamese).toContain('lang="vi"');
  for (const text of ['Thông báo', 'Tất cả', 'Chưa đọc', 'Đã đọc tất cả', 'Sẵn sàng để nhận', 'Trước', 'Sau', 'Thử lại']) expect(vietnamese).toContain(text);
  for (const text of ['Notification', 'Unread', 'Mark', 'Ready', 'Next', 'Previous', 'Unable']) expect(vietnamese).not.toContain(text);
  const staff = page(false, 'STORE_ADMIN');
  expect(staff).toContain('lang="en"');
  expect(staff).toContain('Ready for pickup');
  expect(staff).not.toContain('Thông báo');
  const session = authService.getSnapshot();
  vi.spyOn(authService, 'getSnapshot').mockReturnValue({ ...session, status: 'authenticated', user: account('END_CUSTOMER') });
  expect(renderToStaticMarkup(createElement(provider.PageLanguage, { customer: true, children: createElement(NotificationBell) }))).toContain('aria-label="Thông báo"');
});

it('explains the release of an expired order without rounding the ID', () => {
  const row = ordered('ORDER_EXPIRED', 'Order expired', 'Order #9007199254740993 has expired. The items are no longer held.');
  expect(notificationText(row, translators.vi).message).toBe('Đơn hàng #9007199254740993 đã hết hạn. Cửa hàng không còn giữ hàng cho bạn.');
});
