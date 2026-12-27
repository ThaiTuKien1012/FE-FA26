// Run with node --import tsx against an isolated Vite server. All API traffic is intercepted in Chrome.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { storefrontFixture } from './storefront.fixtures.ts';

import { configView, snapshot, matrix } from './f03.fixtures.ts';
import { configuration, efimRequestFixture, runFixture, progressFixture } from './f05.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Use an isolated Vite origin on loopback');
const evidence = process.env.PASPM_TEST_SCREENSHOTS;
const profile = await mkdtemp(join(tmpdir(), 'paspm-inbox-'));
const defaultChrome = process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome';
const chrome = spawn(process.env.SESSION_TEST_CHROME ?? defaultChrome,
  ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore', windowsHide: true });
const chromeExited = once(chrome, 'exit');
const browserErrors = [];
const pending = new Map();
let ws, nextId = 0;

function call(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 12000);
    pending.set(id, msg => { clearTimeout(timer); msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description || expression);
  return result.result.value;
}
async function waitFor(expression, clue) {
  for (let end = Date.now() + 10000; Date.now() < end; await sleep(50)) if (await evaluate(expression)) return;
  process.stderr.write(JSON.stringify({ body: await evaluate('document.body.innerText.slice(-1300)'), browserErrors }) + '\n');
  throw new Error(`UI timeout: ${clue}`);
}
const has = text => waitFor(`document.body.innerText.includes(${JSON.stringify(text)})`, text);
const el = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el=>el.getClientRects().length&&!el.disabled&&el.textContent.trim()===${JSON.stringify(text)})`;
async function click(selector, text) {
  const query = el(selector, text);
  await waitFor(`Boolean(${query})`, text);
  await evaluate(`${query}.click()`);
}
const navigate = path => evaluate(`history.pushState({}, '', ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent('popstate'))`);


let role, userId = 0, rows = [], unreadCount = 0, offline = false, failWrite = false, holdList = false;
let paymentStatus = 'UNPAID', fulfillmentStatus = 'PENDING_PAYMENT', attemptStatus = 'PENDING';
const checkout = '/api/storefront/fixture-store/checkout/orders/';
const expiresAt = new Date(Date.now() + 600000).toISOString();
let normalOrder, wrongPayment = false;
const attempts = [];
const calls = [];
const badge = 'button[aria-label^="Notifications"]';
const dialog = 'section[aria-label="Notifications"]';
const slug = 'fixture-store';
const notice = (type, entityType, entityId, title, message, notificationId = 1) => ({
  type, entityType, entityId, title, message, notificationId, storeId: 1, storeSlug: slug, isRead: false,
  createdAt: new Date(Date.now() - notificationId * 300000).toISOString(),
});
const page = (items, pageSize = 20) => ({ items, page: 0, pageSize, totalElements: items.length });
const campaign = { campaignId: 43, name: 'Weekend essentials', status: 'ACTIVE', selectedLayoutId: 91, activatedAt: '2026-11-25T03:30:00Z' };

async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  const path = url.pathname, method = request.method;
  if (url.origin !== origin || path.startsWith('/videos/')) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!path.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
  calls.push(method + ' ' + path + url.search);
  let data, code = 200;
  const size = Number(url.searchParams.get('pageSize') || 20);
  const front = storefrontFixture(path, method);
  const order = { orderId: 17, currency: 'VND', subtotal: 18000, totalAmount: 18000, savings: 0, paidAmount: 0,
    version: 1, fulfillmentStatus, paymentStatus, paymentMethod: 'SEPAY_TRANSFER',
    createdAt: new Date().toISOString(), expiresAt,
    items: [{ productId: 7, name: 'Fresh oranges', quantity: 1, unitPrice: 18000, discountAmount: 0, lineTotal: 18000 }] };
  const status = role === 'SYSTEM_ADMIN' ? 'FAILED' : 'COMPLETED';
  const run = { ...runFixture(status), algorithm: 'EFIM', patternCount: 0 };
  const transfer = { orderId: 17, fulfillmentStatus, paymentStatus, attemptStatus, expiresAt, amount: 18000,
    transferDescription: 'Fixture description', bankCode: 'Fixture', accountNumber: '0123', qrUrl: 'https://example.invalid/qr' };
  if (method === 'POST' && path === '/api/auth/login') data = { accessToken: 'fixture', tokenType: 'Bearer', expiresIn: 3600, csrfToken: 'fixture' };
  else if (method === 'GET' && path === '/api/auth/me') data = { userId, storeId: ['MERCHANDISER','STORE_ADMIN'].includes(role) ? 1 : null,
    name: 'An Nguyen', email: 'an@example.invalid', status: 'ACTIVE', roleCode: role, emailVerified: true };
  else if (path.startsWith('/api/notifications')) {
    assert.equal(request.postData, undefined);
    assert.ok(role);
    if (method === 'GET' && path === '/api/notifications/unread-count') data = { unreadCount };
    else if (method === 'GET' && path === '/api/notifications') {
      const index = Number(url.searchParams.get('page'));
      assert.equal(size, 20);
      const items = url.searchParams.get('unreadOnly') === 'true' ? rows.filter(r => !r.isRead) : rows;
      data = { items: items.slice(index * size, (index + 1) * size), page: index, pageSize: size, totalElements: items.length };
      while (holdList) await sleep(30);
      if (offline) { code = 503; data = { error: 'Internal fixture error' }; }
    } else if (method === 'PATCH') {
      await sleep(60);
      if (failWrite) { code = 404; data = {}; }
      else if (path === '/api/notifications/read-all') {
        data = { updatedCount: unreadCount };
        rows.forEach(r => { r.isRead = true; });
        unreadCount = 0;
      } else {
        data = rows.find(r => path === '/api/notifications/' + r.notificationId + '/read');
        assert.ok(data && !data.isRead);
        data.isRead = true;
        unreadCount--;
      }
    }
  } else if (normalOrder && method === 'POST' && path === checkout + normalOrder + '/payment-attempts') {
    const key = new Headers(request.headers).get('Idempotency-Key');
    assert.ok(key);
    attempts.push({ orderId: normalOrder, key });
    if (attempts.length === 1) { code = 503; data = {}; }
    else { attemptStatus = 'PENDING'; data = { ...transfer, orderId: normalOrder, attemptStatus }; }
  } else if (front) { data = front.body; code = front.status; }
  else if (method === 'GET') {
    if (path === '/api/store/profile') data = { storeId: 1, name: 'Fresh Market', slug, status: 'ACTIVE', version: 1 };
    else if (path === '/api/storefront/fixture-store/cart') data = { store: { storeSlug: slug, name: 'Fresh Market' }, items: [], version: 1, subtotal: 0 };
    else if (path === '/api/system/stores') data = page([{ storeId: 1, name: 'Fresh Market' }], size);
    else if (path === '/api/system/mining/config') data = configuration;
    else if (path === '/api/categories') data = [];
    else if (path === '/api/products/1') data = { id: 1, name: 'Product 001', sku: 'SKU-1', unit: 'EA', status: 'ACTIVE' };
    else if (path === '/api/products') data = { content: [], page: 0, totalPages: 0, pageSize: size, totalElements: 0 };
    else if (path === '/api/utility/config') data = configView;
    else if (path === '/api/utility/expiry-push-batches') data = { ...page([], size), warnings: [], asOfDate: '2026-12-27', timeZone: 'Asia/Ho_Chi_Minh' };
    else if (path === '/api/utility/snapshots') data = page([snapshot()], size);
    else if (path === '/api/utility/snapshots/21') data = snapshot();
    else if (path === '/api/utility/snapshots/21/matrix') data = matrix();
    else if (path === '/api/transactions') data = { content: [], page: 0, totalElements: 0, pageSize: size };
    else if (/^\/api\/(system\/mining\/stores\/1|mining)\/requests/.test(path)) {
      if (path.endsWith('/requests')) data = page([efimRequestFixture(status)], size);
      if (path.endsWith('/17')) data = efimRequestFixture(status);
      if (path.endsWith('/17/runs')) data = [run];
      if (path.endsWith('/17/progress')) data = progressFixture(status);
    } else if (path === '/api/mining/runs/42') data = run;
    else if (path === '/api/mining/runs/42/patterns') data = page([], size);
    else if (path === '/api/storefront/active-layout') data = { defaultLayout: true, campaign: null, layout: null };
    else if (path === '/api/campaigns') data = page([campaign], size);
    else if (path === '/api/dashboard/campaigns/43/analytics') data = { ...campaign, intervals: [], dailyRevenue: [], interactionBreakdown: [],
      timeZone: 'Asia/Ho_Chi_Minh', historyCoverage: 'COMPLETE', revenueCoverage: 'COMPLETE', interactionCoverage: 'COMPLETE',
      storeRevenue: 0, completedPaidOrders: 0, totalClicks: 0, totalAddToCartClicks: 0 };
    else if (path === '/api/store/orders/17' || path === checkout + '17') data = order;
    else if (path === checkout + '17/payment') data = { ...transfer, orderId: wrongPayment ? 18 : 17 };
    else if (path === checkout + '18') data = { ...order, orderId: 18 };
    else if (path === checkout + '18/payment') data = { ...transfer, orderId: 18 };
    else if (path === checkout + '19') data = { ...order, orderId: 19, paymentMethod: 'PAY_AT_PICKUP' };
    else if (path === checkout + '19/payment') data = { orderId: 19, paymentStatus, fulfillmentStatus };
    else if (path === '/api/store/payments/sepay/account') data = { configured: false, version: 0 };
    else if (path === '/api/store/payments/reconciliation' || path === '/api/system/payments/reconciliation')
      data = [{ eventId: 8, status: 'MANUAL_REVIEW', direction: 'IN', amount: 1000, receivedAt: order.createdAt }];
  }
  if (data === undefined) { browserErrors.push(method + ' ' + path); code = 500; data = {}; }
  return call('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
    body: Buffer.from(JSON.stringify(data)).toString('base64') });
}
const find = selector => `document.querySelector(${JSON.stringify(selector)})`;
async function press(selector) {
  await waitFor(`${find(selector)} && !${find(selector)}.disabled`, selector);
  await evaluate(`${find(selector)}.click()`);
}
const closed = () => waitFor('!' + find(dialog), 'closed');
const toggle = () => press(badge);
const close = () => press('[aria-label="Close notifications"]');
const resize = width => call('Emulation.setDeviceMetricsOverride', { width, height: width < 640 ? 740 : 900, deviceScaleFactor: 1, mobile: width < 640 });
async function screenshot(file) {
  if (!evidence) return;
  await mkdir(evidence, { recursive: true });
  const result = await call('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(evidence, file + '.png'), Buffer.from(result.data, 'base64'));
}
try {
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await Promise.race([once(ws, 'open'), once(ws, 'error').then(() => { throw new Error('Chrome connection failed'); })]);
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.id) {
      pending.get(data.id)?.(data);
      pending.delete(data.id);
    } else if (data.method === 'Fetch.requestPaused') void fixture(data.params).catch(error => {
      if (error.message !== 'Invalid InterceptionId.') browserErrors.push(error.message);
      return call('Fetch.failRequest', { requestId: data.params.requestId, errorReason: 'Failed' }).catch(() => {});
    });
  });
  await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(5000);' });
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Page.navigate', { url: origin + '/login' });
  const auth = "await import(performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/services/authService.ts').name)";

  await waitFor("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')", 'auth');
  await has('Sign in to your account');
  assert.equal(await evaluate(find(badge)), null);
  assert.equal(calls.some(c => c.includes('/notifications')), false);
  const enabled = await evaluate("(async()=> (await import('/src/config/features.ts')).BANK_TRANSFER_ENABLED)()");
  const login = async (next, path) => {
    role = next;
    userId++;
    await evaluate(`(async()=>{const {authService}=${auth};authService.endLocal();await authService.authenticate('/api/auth/login',{email:'test@example.invalid', password:'fixture'})})()`);
    await navigate(path);
    await waitFor(`${find(badge)}?.ariaLabel === "Notifications, ${unreadCount} unread"`, role);
    await closed();
  };
  async function openRow(item) {
    rows = [item];
    unreadCount = 1;
    await toggle();
    await waitFor(`${find(dialog)}?.innerText.includes(${JSON.stringify(item.title)})`, item.title);
    await press(dialog + ' li button');
    await closed();
  }
  const first = notice('STORE_ORDER_CREATED', 'ORDER', 17, 'New order', 'Order #17 is waiting for preparation.');
  const sample = [
    first, notice('PRODUCT_EXPIRING_SOON', 'INVENTORY_BATCH', 9, 'Sản phẩm sắp hết hạn', 'Sữa tươi Đà Lạt · Lô #9 hết hạn ngày 28/12/2026.', 2),
    notice('STORE_ORDER_PAID', 'ORDER', 18, 'Payment received', 'Order #18 has been paid at pickup.', 3),
    notice('CAMPAIGN_ACTIVATED', 'CAMPAIGN', 43, 'Campaign activated', 'Weekend essentials is now active.', 4),
    notice('STORE_WEIGHTS_UPDATED', 'UTILITY_CONFIG', null, 'Store weights updated', 'Review the latest priority settings.', 5),
  ];
  for (const [next, path] of [['SYSTEM_ADMIN','/admin/mining/history'],['MERCHANDISER','/f03/configuration'],
    ['END_CUSTOMER','/customer-home'],['STORE_ADMIN','/store/profile'],['STORE_ADMIN','/store/orders?order=17']]) {
    rows = structuredClone(sample);
    rows[2].isRead = rows[4].isRead = true;
    unreadCount = 3;
    await login(next, path);
    await toggle();
    await has('Sản phẩm sắp hết hạn');
    for (const width of [320,375,390,420,768,1024,1280,1440]) {
      await resize(width);
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
      assert.equal(await evaluate(`(()=>{
        const panel=${find(dialog)}, bell=${find(badge)}.getBoundingClientRect();
        const account=document.querySelector('[aria-label="Account menu"]').getBoundingClientRect();
        const rect=panel.getBoundingClientRect();
        return rect.left>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight && panel.scrollWidth<=panel.clientWidth
          && bell.right<=account.left && bell.width>=40 && bell.top>=0 && bell.bottom<innerHeight && account.right<=innerWidth;
      })()`), true, next + ' ' + width);
      if (next === 'STORE_ADMIN' && [390,1440].includes(width)) await screenshot('inbox-' + width);
    }
    await close();
    console.log('PASS responsive', next, path);
  }

  assert.equal(calls.some(c => c.startsWith('PATCH')), false);
  for (const n of [0,1,99,123]) {
    unreadCount = n;
    await toggle();
    await waitFor(`${find(badge)}.ariaLabel==="Notifications, ${n} unread"`, 'badge');
    assert.equal(await evaluate(find(badge) + '.innerText'), n > 99 ? '99+' : n ? String(n) : '');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape' });
    await closed();
    assert.ok(await evaluate('document.activeElement===' + find(badge)));
  }
  await toggle();
  await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))");
  await closed();
  await toggle();
  await evaluate(`${find('[aria-label="Account menu"]')}.focus()`);
  await press('[aria-label="Account menu"]');
  await closed();
  await has('Profile & Security');
  await toggle();
  await waitFor('!' + find('[aria-label="Account actions"]'), 'avatar closed');
  await close();

  rows = [];
  unreadCount = 0;
  holdList = true;
  await toggle();
  await waitFor(`!!${find('[aria-label="Loading notifications"]')}`, 'skeleton');
  holdList = false;
  await has('No notifications yet');
  await click('button','Unread');
  await has("You're all caught up");
  offline = true;
  await click('button','All');
  await has('Unable to load notifications');
  offline = false;
  rows = Array.from({ length: 21 }, (_, i) => notice('UNKNOWN', 'FUTURE', null, 'Alert ' + (i+1), '<b>Đặng</b>' + 'A'.repeat(470), i + 1));
  unreadCount = 21;
  await click('button', 'Try again');
  await has('Alert 1');
  await has('<b>Đặng</b>');
  await resize(320);
  await sleep(120);
  assert.ok(await evaluate(`[...${find(dialog)}.querySelectorAll('li')].every(el=>el.scrollWidth<=el.clientWidth)`));
  await click('button', 'Unread');
  await click('button', 'Next');
  await has('Alert 21');
  failWrite = true;
  await press(dialog + ' li button');
  await has('Unable to mark as read');
  failWrite = false;
  await evaluate(`(()=>{const b=${find(dialog + ' li button')}; b.click();b.click()})()`);
  await has('Alert 1');
  assert.equal(calls.filter(c => c.endsWith('/21/read')).length, 2);
  assert.ok(calls.includes('GET /api/notifications?page=1&pageSize=20&unreadOnly=true'));
  await press('[title="Mark as read"]');
  await waitFor(`${find(badge)}.ariaLabel==='Notifications, 19 unread'`,'read one');
  await click('button', 'Mark all as read');
  await has("You're all caught up");
  assert.equal(calls.filter(c => c.endsWith('/read-all')).length, 1);
  await click('button','All');
  await has('Alert 1');
  const lists = () => calls.filter(c => c.startsWith('GET /api/notifications?')).length;
  const before = lists();
  await evaluate("Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'))");
  await sleep(150);
  assert.equal(lists(), before);
  rows[0].title = 'Updated while away';
  await evaluate("delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'))");
  await has('Updated while away');
  assert.equal(lists(), before + 1);
  await close();
  console.log('PASS badge, keyboard, filters, retry, read, paging, visibility');
  await resize(1280);
  await openRow(first);
  await has('Order #17');
  await openRow(sample[1]);
  await has('No batches are due');
  await openRow(sample[4]);
  await has('Weight Settings');
  await openRow(sample[3]);
  await has('Weekend essentials');
  await waitFor("location.search==='?campaignId=43'", 'campaign');
  const review = notice('PAYMENT_RECONCILIATION_REQUIRED','RECONCILIATION_EVENT',8,'Store review','Payment exception');
  if (enabled) {
    await openRow(review);
    await has('Event #8');
    await waitFor("document.querySelector('li[aria-current=true]')?.innerText.includes('Event #8')", 'selected event');
  } else {
    const previous = await evaluate('location.href');
    rows = [review];
    unreadCount = 1;
    await toggle();
    await has('Store review');
    await press(dialog + ' li button');
    await waitFor(`${find(badge)}.ariaLabel==='Notifications, 0 unread'`, 'read with payments disabled');
    assert.equal(await evaluate('location.href'), previous);
    assert.equal(calls.some(c => c.includes('/payments/')), false);
    await close();
  }
  await login('SYSTEM_ADMIN','/admin/mining/history');
  if (enabled) {
    await openRow({ ...notice('PAYMENT_RECONCILIATION_REQUIRED','RECONCILIATION_EVENT',null,'System review','Payment exception'), storeId:null, storeSlug:null });
    await has('Events not assigned to a Store.');
  }
  await openRow(notice('ANALYSIS_SYSTEM_ERROR','MINING_REQUEST',17,'Analysis error','Processing failed'));
  await has('This analysis could not be completed.');
  await login('MERCHANDISER','/f03/configuration');
  await openRow(notice('SNAPSHOT_COMPLETED','SNAPSHOT',21,'Snapshot saved','Open snapshot'));
  await has('Snapshot Matrix');
  await openRow(notice('MINING_COMPLETED','MINING_REQUEST',17,'Analysis finished','Open results'));
  await waitFor("location.search==='?view=history&requestId=17'",'requestId');
  await has('Analysis Overview');
  await waitFor("performance.getEntriesByType('resource').some(e=>e.name.includes('/api/mining/runs/42'))", 'resolved run');
  assert.ok(calls.includes('GET /api/mining/runs/42'));
  await login('END_CUSTOMER','/orders');
  const payment = notice('PAYMENT_REQUIRED','ORDER',17,'Payment requested','Review order #17');
  const qr = find('[alt="SePay bank transfer QR code"]');
  await openRow(payment);
  await has('Waiting for payment');
  assert.ok(await evaluate('!!' + qr));
  assert.equal(await evaluate('location.search'), '?store=fixture-store&order=17');
  assert.equal(await evaluate("document.body.innerText.includes('Payment confirmed.')"), false);
  await waitFor("performance.getEntriesByType('resource').filter(e=>e.name.endsWith('/17/payment')).length >= 2", 'SePay polling');
  for (const [pay, fulfillment, attempt, expected] of [
    ['PAID','CONFIRMED','PAID','Payment confirmed.'],
    ['UNPAID','CANCELLED',null,'no longer accepting transfers'],
    ['UNPAID','EXPIRED','EXPIRED','transfer deadline has passed'],
    ['REVIEW_REQUIRED','PENDING_PAYMENT','MANUAL_REVIEW','Your transfer needs review'],
    ['UNPAID','PENDING_PAYMENT',null,'Bank transfer instructions are unavailable'],
  ]) {
    paymentStatus = pay;
    fulfillmentStatus = fulfillment;
    attemptStatus = attempt;
    const reads = calls.filter(c => c.endsWith('/payment')).length;
    await openRow({ ...payment, isRead:false });
    await has(expected);
    assert.ok(calls.filter(c => c.endsWith('/payment')).length > reads);
    assert.equal(await evaluate(qr), null);
  }
  wrongPayment = true;
  attemptStatus = 'PENDING';
  await click('button', 'Refresh status');
  await has('Payment could not be verified');
  assert.equal(await evaluate(qr), null);
  wrongPayment = false;
  attemptStatus = null;
  await click('button', 'Refresh status');
  await has('Bank transfer instructions are unavailable');
  assert.equal(calls.some(c => c.endsWith('/payment-attempts')), false);
  // A normal entry for the same order may create an attempt. Explicit retry must reuse its key.
  normalOrder = 17;
  await navigate('/orders?store=fixture-store&order=17');
  await has('Payment could not be verified');
  assert.equal(attempts.length, 1);
  await click('button', 'Refresh status');
  await has('Waiting for payment');
  assert.ok(await evaluate('!!' + qr));
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[1], attempts[0]);
  normalOrder = undefined;
  attemptStatus = null;
  await openRow({ ...payment, isRead: false });
  await has('Bank transfer instructions are unavailable');
  assert.equal(await evaluate(qr), null);
  normalOrder = 18;
  await navigate('/orders?store=fixture-store&order=18');
  await has('Order #18');
  await has('Waiting for payment');
  assert.equal(attempts[2]?.orderId, 18);
  assert.notEqual(attempts[2].key, attempts[0].key);
  normalOrder = undefined;
  attemptStatus = null;
  await evaluate('history.back()');
  await has('Order #17');
  await has('Bank transfer instructions are unavailable');
  assert.equal(await evaluate(qr), null);
  await navigate('/orders?store=fixture-store&order=19');
  await has('Order #19');
  await has('Pay at pickup');
  await waitFor("performance.getEntriesByType('resource').some(e=>e.name.endsWith('/19/payment'))", 'pickup payment');
  assert.equal(await evaluate(qr), null);
  assert.equal(attempts.length, 3);
  console.log('PASS SePay polling, notification isolation, ordinary attempts, retry keys and pickup');
  await toggle();
  await has('Payment requested');
  rows = [];
  unreadCount = 0;
  await login('END_CUSTOMER','/orders');
  await toggle();
  await has('No notifications yet');
  assert.ok(!await evaluate("document.body.innerText.includes('Payment requested')"));
  await evaluate(`(async()=>{const {authService}=${auth};authService.endLocal()})()`);
  await closed();
  assert.equal(await evaluate(find(badge)), null);
  assert.deepEqual(browserErrors, []);
  console.log('PASS deep links, payment safety, account switch and logout. Payment operations enabled:', enabled);
} catch (error) {
  console.error(browserErrors, calls.slice(-15));
  throw error;
} finally {
  holdList = false;
  ws?.close();
  if (chrome.exitCode === null && chrome.signalCode === null) { chrome.kill(); await chromeExited; }
  await rm(profile, { recursive: true, force: true, maxRetries: 4 });
}
