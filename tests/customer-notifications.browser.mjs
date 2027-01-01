// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN), CUSTOMER_TEST_CHROME set to Chrome's executable, and `node --import tsx`.
// The bell of the customer pages: its room in the header, the panel, both languages, the order it opens, and reading in the background.
// PASPM_NOTICE_PICTURES=<folder> also saves pictures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const pictures = process.env.PASPM_NOTICE_PICTURES;
const profile = mkdtempSync(join(tmpdir(), 'paspm-notices-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], unexpected = [], calls = [], passed = [];

const store = { storeSlug: 'demo-a', name: 'Tiệm Cà phê Phố Huế', industry: 'FOOD_BEVERAGE', iconUrl: null, bannerUrl: null, productCount: 1 };
const soon = minutes => new Date(Date.now() + minutes * 60_000).toISOString();
const item = { productId: 11, name: 'Cà phê sữa đá', quantity: 1, unitPrice: 42000, discountAmount: 0, lineTotal: 42000 };
// Order 40 waits for a transfer. 39 to 21 are older; 20 is on the second page only.
const orders = Array.from({ length: 21 }, (_, n) => ({ orderId: 40 - n, version: 1, paymentMethod: n < 3 ? 'SEPAY_TRANSFER' : 'PAY_AT_PICKUP', fulfillmentStatus: 'PENDING_PAYMENT',
  paymentStatus: 'UNPAID', totalAmount: 42000, createdAt: '2026-12-30T03:00:00Z', expiresAt: soon(20) }));
const attempts = new Map([[40, 1]]); // the orders that already have a transfer to show
const row = (notificationId, type, entityId, title, message, extra = {}) => ({ notificationId, type, title, message, entityType: 'ORDER', entityId, storeId: 7, storeSlug: 'demo-a', isRead: false, createdAt: soon(-notificationId * 7), ...extra });
const fresh = () => [
  row(1, 'PAYMENT_REQUIRED', 40, 'Payment required', 'Please complete payment for order #40.'),
  row(2, 'ORDER_CREATED', 39, 'Order placed', 'Your order #39 has been placed.'),
  row(3, 'ORDER_PREPARING', 38, 'Preparing your order', 'The store is preparing order #38.'),
  row(4, 'ORDER_READY', 37, 'Ready for pickup', 'Order #37 is ready for pickup.'),
  row(5, 'ORDER_COMPLETED', 36, 'Order completed', 'Order #36 is complete.'),
  row(6, 'ORDER_CANCELLED', 35, 'Order cancelled', 'Order #35 has been cancelled.'),
  row(7, 'ORDER_PAYMENT_SUCCEEDED', 34, 'Payment successful', 'We received your payment for order #34.'),
  row(8, 'SOMETHING_NEW', null, 'A new kind of news', 'The store sent news on 2026-12-20.', { isRead: true, createdAt: '2026-12-20T03:00:00Z' }),
];
let rows = fresh(), denied = false, signedIn = false;
const user = { userId: 12, name: 'Khách Mẫu', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true, hasPassword: true, googleLinked: false, createdAt: '2026-11-01T00:00:00Z' };
function answer(path, method, url) {
  if (path === '/api/auth/refresh' && !signedIn) return [401, {}];
  if (path === '/api/auth/login') signedIn = true;
  if (path === '/api/auth/logout') signedIn = false;
  if (path === '/api/auth/refresh' || path === '/api/auth/login') return [200, { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' }];
  if (path === '/api/auth/me' || path === '/api/users/me') return [200, user];
  if (path === '/api/auth/logout') return [200, {}];
  if (path.startsWith('/api/notifications')) {
    if (denied) return [401, {}];
    const unreadCount = () => rows.filter(one => !one.isRead).length;
    if (path.endsWith('/unread-count')) return [200, { unreadCount: unreadCount() }];
    if (method === 'GET') {
      const items = url.searchParams.get('unreadOnly') === 'true' ? rows.filter(one => !one.isRead) : rows;
      return [200, { items, page: 0, pageSize: 20, totalElements: items.length }];
    }
    if (path.endsWith('/read-all')) { const updatedCount = unreadCount(); rows = rows.map(one => ({ ...one, isRead: true })); return [200, { updatedCount }]; }
    const one = rows.find(value => path === `/api/notifications/${value.notificationId}/read`);
    one.isRead = true;
    return [200, one];
  }
  if (path === '/api/storefront/stores') return [200, [store]];
  const rest = path.replace('/api/storefront/demo-a', '');
  if (rest === '/home') return [200, { store, campaignName: null, fallbackType: null, zones: [], catalog: [], highlights: [] }];
  if (rest === '/products') return [200, { items: [], page: 0, pageSize: Number(url.searchParams.get('pageSize')) || 20, totalElements: 0 }];
  if (rest === '/category-shelves') return [200, []];
  if (rest === '/suggestions') return [200, { forYou: [], buyAgain: [] }];
  if (rest === '/interactions') return [202, {}];
  if (rest === '/cart') return [200, { cartId: 9, store, version: 1, currency: 'VND', updatedAt: null, items: [{ itemId: 1, productId: 11, name: item.name, imageUrl: null, unit: 'bottle', quantity: 12, unitPrice: 42000, discountAmount: 0, lineTotal: 504000, state: 'AVAILABLE' }], subtotal: 504000, savings: 0 }];
  if (rest === '/checkout/orders') { const page = Number(url.searchParams.get('page')), size = Number(url.searchParams.get('pageSize')); return [200, orders.slice(page * size, (page + 1) * size)]; }
  const order = orders.find(one => new RegExp(`^/checkout/orders/${one.orderId}(/|$)`).test(rest));
  if (!order) return rest.startsWith('/checkout/orders/') ? [404, { error: 'x' }] : undefined;
  if (/\/orders\/\d+$/.test(rest)) return [200, { ...order, currency: 'VND', subtotal: 42000, savings: 0, paidAmount: order.paymentStatus === 'PAID' ? 42000 : 0, contact: null, items: [item] }];
  if (method === 'POST' && rest.endsWith('/payment-attempts')) attempts.set(order.orderId, 1);
  const shown = order.paymentMethod === 'SEPAY_TRANSFER' && attempts.has(order.orderId);
  return [200, { orderId: order.orderId, paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, fulfillmentStatus: order.fulfillmentStatus, attemptStatus: shown ? order.paymentStatus === 'PAID' ? 'PAID' : 'PENDING' : null,
    qrUrl: null, bankCode: shown ? 'MB' : null, accountNumber: shown ? '0000000000' : null, accountName: shown ? 'CONG TY MAU' : null, amount: shown ? 42000 : null,
    transferDescription: shown ? 'DEMO' + order.orderId : null, transferReference: shown ? 'DEMO' + order.orderId : null, createdAt: order.createdAt, expiresAt: order.expiresAt }];
}

let ws, id = 0;
const waiting = new Map();
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const key = ++id, timer = setTimeout(() => { waiting.delete(key); reject(new Error('CDP timeout: ' + method)); }, 15000);
  waiting.set(key, { resolve, reject, timer });
  ws.send(JSON.stringify({ id: key, method, params }));
});
async function respond({ requestId, request }) {
  const url = new URL(request.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return call('Fetch.continueRequest', { requestId });
  if (url.origin !== origin) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
  calls.push(request.method + ' ' + url.pathname);
  const [status, body] = answer(url.pathname, request.method, url) ?? [];
  if (!status) unexpected.push(request.method + ' ' + url.pathname);
  return call('Fetch.fulfillRequest', { requestId, responseCode: status ?? 500, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, ...url.pathname.startsWith('/api/auth/') ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : []], body: Buffer.from(JSON.stringify(body ?? {})).toString('base64') });
}
async function run(expression) {
  const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? expression);
  return result.value;
}
async function until(expression, label) {
  for (let end = Date.now() + 10_000; Date.now() < end; await sleep(40)) if (await run(expression)) return;
  throw new Error(`timeout: ${label}\n` + await run('location.href + "\\n" + document.body.innerText.slice(0, 1500)'));
}
const count = text => calls.filter(value => value === text).length;
const calm = async () => { for (let size = -1; size !== calls.length;) { size = calls.length; await sleep(250); } };
const size = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const open = async path => { await run('window.__old = 1'); await call('Page.navigate', { url: origin + path }); await until("!window.__old && document.readyState === 'complete' && !!document.querySelector('.customer-header')", path); await until(`!!document.querySelector(${JSON.stringify(bell)})`, 'bell'); await calm(); };
const picture = async name => { if (!pictures) return; mkdirSync(pictures, { recursive: true }); await sleep(150); const { data } = await call('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(pictures, name + '.png'), Buffer.from(data, 'base64')); };
const bell = '.customer-header button[aria-haspopup="dialog"]', panel = 'section[role="dialog"].fixed';
const click = selector => run(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ' + ${JSON.stringify(selector)}); el.click(); })()`);
const openPanel = async () => { await click(bell); await until(`!!document.querySelector('${panel} li')`, 'panel rows'); };
async function follow(notificationId) { // the row of this notification, as the customer clicks it
  rows = fresh();
  await openPanel();
  await click(`${panel} li:nth-child(${notificationId}) > button`);
  await until(`!document.querySelector('${panel}')`, 'panel closes');
}
const shown = number => `document.querySelector('.customer-orders-detail-summary h2')?.innerText.includes('#${number}')`;
const chooseOrder = number => run(`[...document.querySelectorAll('.customer-orders-row')].find(row => row.innerText.includes('#${number}')).querySelector('a').click()`);
const mark = 'history.state?.fromNotification';
const language = value => run(`localStorage.setItem('paspm.language', '${value}')`);
const done = label => { passed.push(label); console.log('PASS ' + label); };

try {
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) { const one = waiting.get(message.id); waiting.delete(message.id); clearTimeout(one?.timer); message.error ? one?.reject(new Error(message.error.message)) : one?.resolve(message.result); }
    else if (message.method === 'Fetch.requestPaused') void respond(message.params).catch(error => { if (!/InterceptionId|CDP timeout/.test(error.message)) errors.push(error.message); });
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
  });
  for (const method of ['Page.enable', 'Runtime.enable']) await call(method);
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await size(1280, 800);

  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Page.navigate', { url: origin + '/login?returnStore=demo-a&returnHome=1' });
  await until("!!document.querySelector('#identifier')", 'sign-in form');
  await run(`for (const [selector, value] of [['#identifier', 'fixture@example.invalid'], ['#passcode', 'Fixture-password-2026!']]) { const input = document.querySelector(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }
    document.querySelector('#identifier').closest('form').requestSubmit()`);
  await until(`!!document.querySelector(${JSON.stringify(bell)})`, 'signed in');

  // ---- a. The order that a notification opens, next to the orders the customer chooses.
  await open('/orders?store=demo-a');
  await until(shown(40), 'first order');
  await run("document.querySelector('.customer-orders-history').dataset.same = 'yes'");
  const listReads = () => count('GET /api/storefront/demo-a/checkout/orders');
  await follow(2);
  await until(shown(39), 'order of the notification');
  await until("document.body.innerText.includes('Bank transfer instructions are unavailable')", 'inspection only');
  await calm();
  assert.equal(attempts.has(39), false, 'a notification must not start a transfer');
  assert.ok(await run(mark));
  assert.equal(await run("document.querySelector('.customer-orders-history').dataset.same"), 'yes', 'the list is not built again');

  let reads = listReads();
  await run('scrollTo(0, 400)');
  const place = await run("document.querySelector('.customer-orders-list').getBoundingClientRect().top");
  await chooseOrder(38);
  await until(shown(38), 'order chosen by the customer');
  await until("document.body.innerText.includes('DEMO38')", 'the transfer of an order chosen by the customer');
  assert.equal(await run(mark) ?? null, null, 'the mark must not pass to the next order');
  assert.equal(listReads(), reads, 'choosing an order does not read the list again');
  assert.equal(await run("document.querySelector('.customer-orders-history').dataset.same"), 'yes');
  assert.ok(Math.abs(await run("document.querySelector('.customer-orders-list').getBoundingClientRect().top") - place) < 2, 'the list keeps its place');

  await run('history.back()');
  await until(shown(39), 'Back to the order of the notification');
  await until("document.body.innerText.includes('Bank transfer instructions are unavailable')", 'still inspection only after Back');
  await calm();
  assert.ok(await run(mark));
  assert.equal(attempts.has(39), false);
  assert.equal(listReads(), reads, 'Back does not read the list again');
  await run('history.forward()');
  await until("document.body.innerText.includes('DEMO38')", 'Forward to the chosen order');
  await run('history.back()');
  await until(shown(39), 'Back again');
  await chooseOrder(39);
  await until("document.body.innerText.includes('DEMO39')", 'the same order, now chosen by the customer');
  assert.equal(attempts.has(39), true);
  done('an order chosen after a notification behaves normally, the list stays, Back and Forward work');

  await follow(1);
  await until(shown(40), 'order 40');
  await until("document.body.innerText.includes('DEMO40')", 'the transfer that already exists');
  await calm();
  reads = listReads();
  const detailReads = count('GET /api/storefront/demo-a/checkout/orders/40');
  Object.assign(orders[0], { paymentStatus: 'PAID', fulfillmentStatus: 'CONFIRMED', version: 2 });
  orders[1].fulfillmentStatus = 'CANCELLED'; orders[1].version = 2;
  await follow(1);
  await until("document.querySelector('.customer-orders-detail-summary [data-order-status]')?.dataset.orderStatus === 'CONFIRMED'", 'the open order is refreshed');
  assert.ok(count('GET /api/storefront/demo-a/checkout/orders/40') > detailReads);
  await until("[...document.querySelectorAll('.customer-orders-row')].find(row => row.innerText.includes('#39')).innerText.includes('Cancelled')", 'the list is refreshed too');
  assert.ok(listReads() > reads);
  assert.equal(await run("document.querySelector('.customer-orders-history').dataset.same"), 'yes', 'refreshed in place');
  assert.ok(await run("document.activeElement === document.querySelector('.customer-orders-detail-summary h2')"), 'focus goes to the order');
  done('a notification of the open order refreshes it');

  await size(390, 800);
  await open('/orders?store=demo-a&order=37');
  await follow(3);
  await until(shown(38), 'phone: order of the notification');
  Object.assign(orders[2], { paymentStatus: 'PAID', fulfillmentStatus: 'PREPARING', version: 2 });
  await follow(3);
  await until("document.querySelector('.customer-orders-detail-summary [data-order-status]')?.dataset.orderStatus === 'PREPARING'", 'phone: refreshed');
  await run('history.go(-2)');
  await until(shown(37), 'phone: Back to the order before');
  done('the same on a phone');

  // ---- b and c. The bell and the panel in both languages.
  const header = `(() => {
    const visible = [...document.querySelectorAll('.fm-header-actions button, .customer-header .fm-logo')].filter(el => el.checkVisibility()).map(el => ({ name: el.getAttribute('aria-label') ?? el.innerText, ...el.getBoundingClientRect().toJSON() }));
    const overlaps = visible.flatMap((a, n) => visible.slice(n + 1).filter(b => a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5).map(b => a.name + ' / ' + b.name));
    const actions = visible.slice(1), middle = new Set(actions.map(one => Math.round((one.top + one.bottom) / 2)));
    const bell = document.querySelector(${JSON.stringify(bell)}).getBoundingClientRect();
    const badge = document.querySelector(${JSON.stringify(bell)} + ' span').getBoundingClientRect();
    const cart = document.querySelector('.fm-cart-trigger').getBoundingClientRect(), face = document.querySelector('.customer-header-account').getBoundingClientRect();
    return { bell: [bell.width, bell.height], overlaps, rows: middle.size, out: visible.filter(one => one.left < 0 || one.right > innerWidth).map(one => one.name),
      badge: badge.right <= face.left + 1 && badge.left >= cart.right, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth, menu: !!document.querySelector('.customer-header-menu')?.checkVisibility() };
  })()`;
  const view = `(() => { const el = document.querySelector('${panel}'), box = el.getBoundingClientRect();
    const cut = [...el.querySelectorAll('button, h2, p, time, span')].filter(one => one.scrollWidth > one.clientWidth + 1 && one.clientWidth > 1 && getComputedStyle(one).display !== 'inline').map(one => one.innerText);
    const wrapped = [...el.querySelectorAll('button')].filter(one => !one.closest('li') && (range => { range.selectNodeContents(one); return new Set([...range.getClientRects()].filter(line => line.width > 20).map(line => Math.round(line.top))).size > 1; })(document.createRange())).map(one => one.innerText);
    return { inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight, cut, wrapped, lang: el.lang, text: el.innerText, labels: [...el.querySelectorAll('[aria-label]')].map(one => one.ariaLabel).join('|'), foreign: [...el.querySelectorAll('li [lang="en"]')].map(one => one.innerText) }; })()`;
  const english = /[\p{L}]*(Notification|Unread|Mark|Order|Ready|Payment|ago|Yesterday|Previous|Next|Close)[\p{L}]*/u;
  for (const code of ['en', 'vi']) for (const [width, height] of [[1280, 800], [768, 1000], [390, 800], [320, 568]]) for (const path of ['/customer-home?store=demo-a', '/orders?store=demo-a']) {
    rows = fresh();
    for (let n = 0; n < 120; n++) rows.push(row(200 + n, 'ORDER_READY', 37, 'Ready for pickup', 'Order #37 is ready for pickup.'));
    await size(width, height);
    await language(code);
    await open(path);
    const label = `${code} ${width} ${path}`;
    await until(`document.querySelector(${JSON.stringify(bell)}).innerText === '99+'`, 'badge ' + label);
    assert.deepEqual(await run(header), { bell: [44, 44], overlaps: [], rows: 1, out: [], badge: true, sideways: 0, menu: width < 581 && path.startsWith('/customer-home') }, label);
    rows = fresh();
    await openPanel();
    const seen = await run(view);
    assert.deepEqual({ inside: seen.inside, cut: seen.cut, wrapped: seen.wrapped, lang: seen.lang }, { inside: true, cut: [], wrapped: [], lang: code }, label);
    if (code === 'vi') {
      for (const word of ['Thông báo', 'Tất cả', 'Chưa đọc', 'Đã đọc tất cả', 'Cần thanh toán', 'Bạn hãy thanh toán đơn hàng #40.', 'phút trước', '20/12/2026']) assert.ok(seen.text.includes(word), label + ': ' + word);
      assert.deepEqual(seen.foreign, ['A new kind of news', 'The store sent news on 20/12/2026.']);
      const rest = (seen.text + seen.labels).replaceAll('A new kind of news', '').replaceAll('The store sent news on 20/12/2026.', '');
      assert.equal(english.exec(rest)?.[0], undefined, label);
    } else for (const word of ['Notifications', 'Mark all as read', 'Payment required', 'Please complete payment for order #40.', 'minutes ago', '20-12-2026']) assert.ok(seen.text.includes(word), label + ': ' + word);
    await picture(`bell-${code}-${width}-${path.includes('home') ? 'home' : 'orders'}`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' });
    await until(`!document.querySelector('${panel}')`, 'closed');
    await picture(`header-${code}-${width}-${path.includes('home') ? 'home' : 'orders'}`);
  }
  done('44 px bell in one row and the panel inside the screen, in both languages, from 1280 to 320 px');

  // The language changes while the panel is open: nothing is read again.
  await size(1280, 800);
  await language('en');
  rows = fresh();
  await open('/orders?store=demo-a');
  await openPanel();
  await calm();
  const before = calls.length;
  await run(`[...document.querySelectorAll('.language-switch button')].find(button => button.checkVisibility() && button.lang === 'vi').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await until(`document.querySelector('${panel}').innerText.includes('Cần thanh toán')`, 'panel in Vietnamese');
  assert.equal(calls.length, before);
  await language('en');
  done('the open panel follows the switch without a request');

  // ---- d. Reading in the background.
  denied = true;
  await run("window.dispatchEvent(new StorageEvent('storage', { key: 'x' }))");
  const refreshes = count('POST /api/auth/refresh'), unread = count('GET /api/notifications/unread-count');
  for (let n = 1; n <= 3; n++) {
    await run("Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'))");
    await run("delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'))");
    await calm();
  }
  assert.ok(count('GET /api/notifications/unread-count') >= unread + 3, 'the background did read');
  assert.equal(count('POST /api/auth/refresh'), refreshes, 'a background read must never use a session refresh');
  denied = false;
  done('a refused background read uses no session refresh');

  await open('/orders?store=demo-a');
  // The next background read is 30 s away: a fake clock makes it due, before and after signing out.
  await call('Page.addScriptToEvaluateOnNewDocument', { source: 'const real = window.setTimeout; window.setTimeout = (fn, ms, ...rest) => real(fn, ms === 30000 ? 300 : ms, ...rest);' });
  await open('/orders?store=demo-a');
  const due = count('GET /api/notifications/unread-count');
  await sleep(1500);
  assert.ok(count('GET /api/notifications/unread-count') >= due + 2, 'the background reads while signed in');
  await click('.customer-header-account button[aria-expanded]');
  await run("[...document.querySelectorAll('.customer-header-account button')].find(button => /Sign out/.test(button.innerText)).click()");
  await until(`!document.querySelector(${JSON.stringify(bell)})`, 'no bell for a guest');
  await calm();
  const last = calls.filter(value => value.includes('/api/notifications')).length;
  await sleep(2000);
  assert.equal(calls.filter(value => value.includes('/api/notifications')).length, last, 'reading stops with the session');
  done('background reading stops when the customer signs out');

  assert.deepEqual({ errors, unexpected }, { errors: [], unexpected: [] });
  console.log(JSON.stringify({ result: 'PASS', checks: passed.length }));
} catch (error) {
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, errors, unexpected, calls: calls.slice(-15) }, null, 2));
  process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
  await new Promise(resolve => chrome.exitCode !== null || chrome.signalCode ? resolve() : chrome.once('exit', resolve));
  // Chrome's helper processes may still write for a moment.
  for (let n = 0; n < 20; n++) try { rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(100); }
}
