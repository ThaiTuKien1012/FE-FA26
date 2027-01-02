import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { badgeText, createInbox, InboxError, notificationDate, notificationMessageParts, notificationTime, notificationTooltip, type NotificationItem } from '../src/features/notifications/inbox';
import { InboxController, pollDelay } from '../src/features/notifications/inboxController';
import { eventRule, events, notificationPath } from '../src/features/notifications/notificationNavigation';
import { ROLE_PERMISSIONS, type AuthUser } from '../src/services/authService';
import { BANK_TRANSFER_ENABLED } from '../src/config/features';

const id = '9223372036854775807';
const row: NotificationItem = {
  notificationId: id, type: 'ORDER_READY', title: 'Ready for pickup', message: 'Order #9007199254740993 is ready for pickup.',
  entityType: 'ORDER', entityId: '9007199254740993', storeId: 1, storeSlug: 'fixture-store',
  isRead: false, createdAt: '2026-12-25T00:00:00Z',
};
const wire = JSON.stringify(row).replace('"' + id + '"', id).replace('"9007199254740993"', '9007199254740993');
const page = (items = [row], index = 0, total = items.length) => ({ items, page: index, pageSize: 20, totalElements: total });
const signal = new AbortController().signal;
function account(role: AuthUser['role']): AuthUser {
  return { id: '1', name: 'Test', email: '', role, storeId: 1, avatarText: 'T', ...ROLE_PERMISSIONS[role] };
}

test('all four requests preserve int64 and plain text, send only approved parameters and no PATCH bodies', async () => {
  const replies = [`{"items":[${wire}],"page":2,"pageSize":20,"totalElements":41}`,
    '{"unreadCount":81}', wire.replace('false', 'true'), '{"updatedCount":81}'];
  const calls: unknown[] = [];
  const api = createInbox(async (url, init, mode) => {
    calls.push([url, init?.method, init?.body, mode]);
    assert.equal(init?.signal, signal);
    return new Response(replies.shift());
  });
  assert.deepEqual(await api.list(2, true, signal), page([row], 2, 41));
  assert.equal(await api.unread(signal, true), 81);
  assert.deepEqual(await api.read(id, signal), { ...row, isRead: true });
  assert.equal(await api.readAll(signal), 81);
  assert.deepEqual(calls, [
    ['/api/notifications?page=2&pageSize=20&unreadOnly=true', 'GET', undefined, 'normal'],
    ['/api/notifications/unread-count', 'GET', undefined, 'passive'],
    ['/api/notifications/' + id + '/read', 'PATCH', undefined, 'normal'],
    ['/api/notifications/read-all', 'PATCH', undefined, 'normal'],
  ]);
});
test('API text is preserved even for an unknown event with Vietnamese and markup', async () => {
  const text = wire.replace('ORDER_READY', 'FUTURE').replace('Ready for pickup', 'Đơn hàng')
    .replace(row.message, '<b>Đã sẵn sàng</b>');
  const api = createInbox(async () => new Response(`{"items":[${text}],"page":0,"pageSize":20,"totalElements":1}`));
  const [item] = (await api.list(0, false, signal)).items;
  assert.equal(item.title, 'Đơn hàng');
  assert.equal(item.message, '<b>Đã sẵn sàng</b>');
  assert.equal(notificationPath(item, account('End-Customer')), null);
});

test('invalid responses and denied requests fail without exposing raw errors', async () => {
  for (const status of [400, 401, 403, 404, 500, 503]) {
    await assert.rejects(createInbox(async () => new Response('private', { status })).read(id, signal),
      (e: unknown) => e instanceof InboxError && e.status === status && !e.message.includes('private'));
  }
  for (const body of ['{}', 'broken', '{"unreadCount":-1}', '{"unreadCount":0.25}']) {
    await assert.rejects(createInbox(async () => new Response(body)).unread(signal));
  }
  const api = createInbox(async () => new Response(wire));
  await assert.rejects(api.read(id, signal));
  await assert.rejects(api.read('0', signal));
  await assert.rejects(api.readAll(signal));
  for (const data of [wire.replace(id,'9223372036854775808'), wire + ',' + wire, wire.replace('false','null')]) {
    await assert.rejects(createInbox(async () => new Response(`{"items":[${data}],"page":0,"pageSize":20,"totalElements":2}`)).list(0, false, signal));
  }
});

test('badge and English time use whole counts and the local calendar', () => {
  assert.deepEqual([0,1,99,100,1000].map(badgeText), ['', '1', '99', '99+', '99+']);
  const now = new Date(2026, 11, 26, 14);
  for (const [delta, expected] of [[0,'Just now'], [5,'5 minutes ago'], [120,'2 hours ago'], [1440,'Yesterday']] as const) {
    assert.equal(notificationTime(new Date(+now - delta * 60000).toISOString(), now), expected);
  }
});

test('date presentation uses Vietnamese day-first time and preserves relative labels', () => {
  assert.equal(notificationDate(new Date('2026-12-28T12:00:00Z')), '28-12-2026');
  assert.equal(notificationTooltip('2026-12-28T12:34:00Z'), '28-12-2026 19:34');
  const now = new Date('2026-12-28T05:00:00Z');
  assert.equal(notificationTime('2026-12-28T04:59:30Z', now), 'Just now');
  assert.equal(notificationTime('2026-12-28T04:00:00Z', now), '1 hour ago');
  assert.equal(notificationTime('2026-12-27T04:00:00Z', now), 'Yesterday');
  assert.equal(notificationTime('2026-12-25T04:00:00Z', now), '25-12-2026');
  const afterMidnight = new Date('2026-12-31T17:05:00Z');
  assert.equal(notificationTime('2026-12-31T16:55:00Z', afterMidnight), 'Yesterday');
  assert.equal(notificationTime('2026-12-30T16:55:00Z', afterMidnight), '30-12-2026');
});

test('notification message dates convert independently and invalid dates stay unchanged', () => {
  const parts = notificationMessageParts('From 2026-12-28 to 2028-02-29, check 2027-02-29.');
  assert.deepEqual(parts.map(part => part.text).join(''), 'From 28-12-2026 to 29-02-2028, check 2027-02-29.');
  assert.deepEqual(parts.filter(part => part.date).map(part => part.text), ['28-12-2026', '29-02-2028']);
  assert.deepEqual(notificationMessageParts('No dates here.'), [{ text: 'No dates here.', date: false, key: 0 }]);
});

test('notification date tokens preserve valid and invalid text for safe rendering', () => {
  const message = 'Due 2026-12-28 and 2028-02-29. Invalid 2027-02-29 and 2026-13-01.';
  const parts = message.split(/(\b\d{4}-\d{2}-\d{2}\b)/g);
  assert.deepEqual(parts.filter((_, index) => index % 2 === 1),
    ['2026-12-28', '2028-02-29', '2027-02-29', '2026-13-01']);
  assert.equal(parts.join(''), message);
  assert.equal('A message without dates'.split(/(\b\d{4}-\d{2}-\d{2}\b)/g).length, 1);
});

const routes: [keyof typeof events, AuthUser['role'], string, string | null][] = [
  ['ANALYSIS_SYSTEM_ERROR','System Admin','MINING_REQUEST','/admin/mining/history?storeId=1&requestId=17'],
  ['PAYMENT_RECONCILIATION_REQUIRED','Store Admin','RECONCILIATION_EVENT',BANK_TRANSFER_ENABLED ? '/payments/operations?eventId=17' : null],
  ['PRIORITY_STRENGTH_UPDATED','Merchandiser','LAMBDA_POLICY','/f03/configuration'],
  ['SNAPSHOT_COMPLETED','Merchandiser','SNAPSHOT','/f03/snapshot/detail?id=17'],
  ['SNAPSHOT_FAILED','Merchandiser','SNAPSHOT','/f03/snapshots'],
  ['MINING_COMPLETED','Merchandiser','MINING_REQUEST','/mining?view=history&requestId=17'],
  ['MINING_FAILED','Merchandiser','MINING_REQUEST','/mining?view=history&requestId=17'],
  ['PRODUCT_EXPIRING_SOON','Store Admin','INVENTORY_BATCH','/f03/product-weights?batches=due'],
  ['PRODUCT_EXPIRING_SOON','Merchandiser','INVENTORY_BATCH','/f03/product-weights?batches=due'],
  ['STORE_WEIGHTS_UPDATED','Store Admin','UTILITY_CONFIG','/f03/configuration'],
  ['CAMPAIGN_ACTIVATED','Store Admin','CAMPAIGN','/store/dashboard?campaignId=17'],
  ['STORE_ORDER_CREATED','Store Admin','ORDER','/store/orders?order=17'],
  ['STORE_ORDER_PAID','Store Admin','ORDER','/store/orders?order=17'],
  ...(['ORDER_OUT_FOR_DELIVERY','ORDER_DELIVERED','ORDER_PAID_CANCELLED','ORDER_CREATED','ORDER_PREPARING','ORDER_READY','PAYMENT_REQUIRED','ORDER_PAYMENT_SUCCEEDED','ORDER_COMPLETED','ORDER_CANCELLED','ORDER_EXPIRED'] as const)
    .map(type => [type,'End-Customer','ORDER','/orders?store=fixture-store&order=17'] as [typeof type, 'End-Customer', string, string]),
];

test('all 23 events respect recipient, entity, store, feature flag and allowedScreens', () => {
  assert.equal(Object.keys(events).length, 23);
  assert.equal(new Set(routes.map(([type]) => type )).size, 23);
  for (const [type, role, entityType, path] of routes) {
    const user = account(role);
    const notice = { ...row, type, entityType, entityId: '17' };
    assert.equal(notificationPath(notice, user), path, type);
    assert.equal(notificationPath(notice, { ...user, allowedScreens: [] }), null);
    assert.equal(notificationPath({ ...notice, entityType: 'OTHER' }, user), null);
    assert.equal(notificationPath(notice, account(role === 'End-Customer' ? 'Store Admin' : 'End-Customer')), null);
    if (role === 'Store Admin' || role === 'Merchandiser') {
      assert.equal(notificationPath({ ...notice, storeId: 2 }, user), null);
      assert.equal(notificationPath(notice, { ...user, storeId: null }), null);
    }
  }
});
test('safe fallback for null IDs, unknown events, global policy and reconciliation', () => {
  const user = account('End-Customer');
  assert.equal(notificationPath(row, user), '/orders?store=fixture-store&order=9007199254740993');
  assert.equal(notificationPath({ ...row, storeSlug: null }, user), '/orders');
  assert.equal(notificationPath({ ...row, entityId: null }, user), '/orders?store=fixture-store');
  assert.equal(notificationPath({ ...row, type: 'NEW_EVENT' }, user), null);
  assert.equal(eventRule('constructor'), undefined);
  const global = { ...row, storeId: null, storeSlug: null, entityId: null };
  assert.equal(notificationPath({ ...global, type: 'PRIORITY_STRENGTH_UPDATED', entityType: 'LAMBDA_POLICY' }, account('Merchandiser')), '/f03/configuration');
  const notice = { ...global, type: 'PAYMENT_RECONCILIATION_REQUIRED', entityType: 'RECONCILIATION_EVENT' };
  const admin = account('System Admin');
  admin.allowedScreens = ['payment-operations'];
  assert.equal(notificationPath(notice, admin), BANK_TRANSFER_ENABLED ? '/payments/operations' : null);
  assert.equal(notificationPath(notice, account('Store Admin')), null);
  assert.equal(notificationPath({ ...row, type: 'MINING_FAILED', entityType: 'MINING_REQUEST' }, account('Merchandiser')), '/mining?view=history');
});

function fixture() {
  return { unread: async () => 23, list: async () => page(), read: async () => ({ ...row, isRead: true }), readAll: async () => 23 };
}
test('StrictMode, hidden tabs, poll when count unchanged, backoff and logout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let counts = 0, lists = 0;
  const modes: string[] = [];
  const controller = new InboxController({ ...fixture(),
    unread: async (_, passive) => { modes.push('count:' + passive); counts++; return 4; },
    list: async (_, _filter, _signal, passive) => {
      modes.push('list:' + passive);
      if (++lists === 3) throw Error();
      return page();
    } });
  controller.start(true)();
  const stop = controller.start(true);
  const tick = async (ms: number) => { t.mock.timers.tick(ms); await flush(); };
  await tick(0);
  assert.deepEqual([counts, lists], [1, 0]);
  controller.show();
  await flush();
  await tick(30000);
  assert.deepEqual([counts, lists], [3, 2]);
  assert.deepEqual(modes, ['count:true', 'count:false', 'list:false', 'count:true', 'list:true']);
  await tick(30000);
  assert.equal(controller.snapshot().data?.items[0], row);
  await tick(30000);
  assert.equal(lists, 3);
  await tick(30000);
  await tick(30000);
  assert.equal(lists, 5);
  assert.equal(pollDelay(20), 480000);
  controller.visibility(false);
  await tick(90000);
  assert.equal(lists, 5);
  controller.visibility(true);
  await tick(0);
  assert.equal(lists, 6);
  assert.deepEqual(modes.slice(-2), ['count:true', 'list:true']);
  stop();
  await tick(30000);
  assert.equal(lists, 6);
  assert.equal(controller.snapshot().count, null);
});
test('old tab and account results cannot overwrite newer data', async () => {
  let resolve!: (value: ReturnType<typeof page>) => void;
  const late = new Promise<ReturnType<typeof page>>(done => { resolve = done; });
  let oldSignal: AbortSignal | undefined;
  const controller = new InboxController({ ...fixture(), list: async (_, unread, signal) => {
    if (unread) return page([]);
    oldSignal = signal;
    return late;
  } });
  const stop = controller.start(true);
  controller.show();
  controller.show(true);
  await flush();
  assert.ok(oldSignal?.aborted);
  resolve(page());
  await flush();
  assert.deepEqual(controller.snapshot().data, page([]));
  controller.show();
  stop();
  await flush();
  assert.equal(controller.snapshot().data, null);
  assert.equal(controller.snapshot().open, false);
  assert.equal(controller.snapshot().unreadOnly, false);
});
test('writes serialize, retry after failure, reload all pages and accept a concurrent arrival', async () => {
  let writes = 0, all = 0;
  const controller = new InboxController({ ...fixture(),
    read: async () => { if (++writes === 1) throw new InboxError(404); return { ...row, isRead: true }; },
    readAll: async () => { all++; return 22; },
    list: async index => index === 1 ? writes > 1 ? page([], 1, 20) : page([row], 1, 21) : page(),
    unread: async () => all ? 1 : 21,
  });
  const stop = controller.start(true);
  controller.show(true, 1);
  await flush();
  await Promise.all([controller.mark(row), controller.mark(row)]);
  assert.equal(writes, 1);
  assert.equal(controller.snapshot().writeError, true);
  assert.equal(controller.snapshot().page, 1);
  await controller.mark(row);
  assert.equal(controller.snapshot().page, 0);
  await controller.mark({ ...row, isRead: true });
  assert.equal(writes, 2);
  await Promise.all([controller.mark(), controller.mark()]);
  assert.equal(all, 1);
  assert.equal(controller.snapshot().count, 1);
  stop();
});

test('failed read-all remains retryable, revocation clears stale inbox data', async () => {
  let denied = false;
  const controller = new InboxController({ ...fixture(),
    unread: async () => { if (denied) throw new InboxError(403); return 1; },
    readAll: async () => { throw new InboxError(503); },
  });
  const stop = controller.start(true);
  controller.show();
  await flush();
  await controller.mark();
  assert.ok(controller.snapshot().writeError);
  assert.equal(controller.snapshot().writing, false);
  assert.deepEqual(controller.snapshot().data, page());
  assert.equal(controller.snapshot().count, 1);
  denied = true;
  await controller.refresh(true);
  assert.equal(controller.snapshot().data, null);
  assert.equal(controller.snapshot().count, null);
  stop();
});

test('denied PATCH clears cached scope and retry only reads the current inbox', async () => {
  for (const status of [401, 403]) for (const selected of [row, undefined]) {
    let writes = 0;
    const deny = async () => { writes++; throw new InboxError(status); };
    const controller = new InboxController({ ...fixture(), read: deny, readAll: deny });
    const stop = controller.start(true);
    controller.show();
    await flush();
    await controller.mark(selected, () => assert.fail('unexpected navigation'));
    const state = controller.snapshot();
    assert.equal(state.loadError, true);
    assert.equal(state.count, null);
    assert.equal(state.data, null);
    assert.equal(state.writing, false);
    await controller.refresh();
    assert.equal(controller.snapshot().loadError, false);
    assert.deepEqual(controller.snapshot().data, page());
    assert.equal(writes, 1);
    stop();
  }
});

test('timeouts and network errors keep the current page and never follow an unconfirmed write', async () => {
  for (const failure of [new DOMException('timeout', 'TimeoutError'), new TypeError('network')]) {
    let offline = false;
    const controller = new InboxController({ ...fixture(),
      list: async () => { if (offline) throw failure; return page(); },
      read: async () => { throw failure; },
    });
    const stop = controller.start(true);
    controller.show();
    await flush();
    offline = true;
    await controller.refresh(true);
    assert.ok(controller.snapshot().loadError);
    await controller.mark(row, () => assert.fail('unexpected navigation'));
    assert.ok(controller.snapshot().writeError);
    assert.deepEqual(controller.snapshot().data, page());
    assert.equal(controller.snapshot().count, 23);
    stop();
  }
});

test('closing, logout or a new session cannot follow a late PATCH', async () => {
  for (const action of ['close', 'logout', 'switch']) {
    const controller = new InboxController(fixture());
    const stop = controller.start(true);
    controller.show();
    await flush();
    let followed = false;
    const request = controller.mark(row, () => { followed = true; });
    if (action === 'close') controller.close();
    else stop();
    const stopNext = action === 'switch' ? controller.start(false) : undefined;
    await request;
    assert.equal(followed, false);
    assert.equal(controller.snapshot().open, false);
    assert.equal(controller.snapshot().data, null);
    stopNext?.();
    stop();
  }
});
