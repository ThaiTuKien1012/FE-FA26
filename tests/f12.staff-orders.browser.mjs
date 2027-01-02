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

const origin = process.env.PASPM_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Use an isolated Vite origin on loopback');
const evidence = process.env.PASPM_TEST_SCREENSHOTS;
const profile = await mkdtemp(join(tmpdir(), 'paspm-f12-staff-'));
const defaultChrome = process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  : process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome';
const chrome = spawn(process.env.SESSION_TEST_CHROME ?? defaultChrome,
  ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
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

const viewports = [320, 390, 768, 1024, 1280, 1440];
const resize = width => call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 640 });
const progress = 'ol[aria-label="Order progress"]';
async function assertProgress(label, completed) {
  const current = `document.querySelector('${progress} [aria-current="step"] > span:last-child')?.textContent.trim()`;
  await waitFor(`${current} === ${JSON.stringify(label)}`, `current step: ${label}`);
  assert.equal(await evaluate(`document.querySelectorAll('${progress} .sr-only').length`), completed);
}

const state = {
  role: 'MERCHANDISER', contactForAll: false, nextWrite: 'conflict', nextRead: 'normal', reads: 0, writes: [],
  order: { orderId: 320, fulfillmentStatus: 'CONFIRMED', paymentStatus: 'PAID', totalAmount: 18000,
    createdAt: '2026-12-04T13:30:00Z', expiresAt: '2026-12-04T13:45:00Z', version: 1 },
};
const summary = () => ({ ...state.order });
const detail = () => ({ ...summary(), currency: 'VND', subtotal: 18000, savings: 2000, paidAmount: 18000,
  items: [{ productId: 5, name: 'Fixture oranges', quantity: 2, unitPrice: 10000, discountAmount: 2000, lineTotal: 18000 }] });
async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (url.origin !== origin || pathname.startsWith('/videos/')) {
    return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  }
  if (!pathname.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
  let code = 200, data;
  if (pathname === '/api/auth/login') data = { accessToken: 'fixture', tokenType: 'Bearer', expiresIn: 3600, csrfToken: 'fixture' };
  else if (pathname === '/api/auth/me') data = { userId: 1, storeId: 2, name: 'Fixture Staff', email: 'staff@example.invalid', status: 'ACTIVE', roleCode: state.role, emailVerified: true };
  else if (pathname === '/api/store/profile' && request.method === 'GET') data = { storeId: 2, name: 'Fixture Store', slug: 'fixture-store', status: 'ACTIVE', address: null, phone: null, iconUrl: null, bannerUrl: null, version: 1 };
  else if (pathname === '/api/products') data = { content: [], totalElements: 0, totalPages: 0 };
  else if (pathname === '/api/categories') data = [];
  else if (pathname === '/api/utility/config') data = {};
  else if (pathname === '/api/store/orders') {
    assert.equal(url.searchParams.get('pageSize'), '20');
    const page = url.searchParams.get('page');
    const status = url.searchParams.get('status');
    data = status && status !== state.order.fulfillmentStatus ? [] : page === '0' ? [summary(), ...Array.from({ length: 19 }, (_, index) => ({ ...summary(), orderId: 319 - index }))]
      : page === '1' ? [{ ...summary(), orderId: 300 }] : [];
  } else if (pathname === '/api/store/orders/320') {
    state.reads += 1;
    await state.readGate;
    if (state.nextRead === 'error') { code = 500; data = { error: 'Fixture failure' }; state.nextRead = 'normal'; }
    // DEC-20261230-02: the backend gives contact to the Store Admin only. contactForAll plays a backend that is not updated yet.
    else data = { ...detail(), contact: state.role === 'STORE_ADMIN' || state.contactForAll
      ? { fullName: 'Pickup Fixture', phone: '0900000000', email: 'pickup@example.test', note: '<b>plain</b>' } : null };
  } else if (pathname === '/api/store/orders/300') {
    data = { ...detail(), orderId: 300, contact: null };
  } else if (pathname === '/api/store/orders/999') { code = 404; data = { error: 'Order not found' }; }
  else if (pathname === '/api/store/orders/320/status' && request.method === 'PATCH') {
    const update = JSON.parse(request.postData);
    const key = Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'idempotency-key')?.[1];
    assert.match(key, /^[a-f0-9-]{36}$/);
    assert.deepEqual(Object.keys(update).sort(), update.status === 'CANCELLED' ? ['expectedVersion', 'reason', 'status'] : ['expectedVersion', 'status']);
    if (update.status === 'CANCELLED') assert.equal(update.reason, 'OUT_OF_STOCK');
    assert.equal(update.expectedVersion, state.order.version);
    state.writes.push({ ...update, key });
    if (state.nextWrite === 'conflict') {
      state.nextWrite = 'normal';
      state.order.version += 1;
      code = 409;
      data = { code: 'ORDER_VERSION_CONFLICT' };
    } else if (state.nextWrite === 'network') {
      state.nextWrite = 'normal';
      return call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    } else {
      if (update.status === 'CANCELLED') {
        assert.equal(state.role, 'STORE_ADMIN');
        assert.equal(state.order.fulfillmentStatus, 'PENDING_PAYMENT');
        assert.equal(state.order.paymentStatus, 'UNPAID');
      } else assert.equal(update.status, { PENDING_PAYMENT: 'PREPARING', CONFIRMED: 'PREPARING', PREPARING: 'READY', READY: 'COMPLETED' }[state.order.fulfillmentStatus]);
      if (update.status === 'COMPLETED') assert.equal(state.role, 'STORE_ADMIN');
      state.order.fulfillmentStatus = update.status;
      if (state.order.paymentStatus === 'UNPAID' && update.status === 'COMPLETED') state.order.paymentStatus = 'PAID';
      state.order.version += 1;
      data = detail();
    }
  } else {
    const store = storefrontFixture(pathname, request.method);
    if (store) { code = store.status; data = store.body; }
    else {
      browserErrors.push(`Unexpected fixture API: ${request.method} ${pathname}`);
      code = 500;
      data = {};
    }
  }
  return call('Fetch.fulfillRequest', { requestId, responseCode: code,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(data)).toString('base64') });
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
  await call('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(5000);' });
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Page.navigate', { url: origin + '/login' });
  const auth = "await import(performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/services/authService.ts').name)";
  const login = async role => {
    state.role = role;
    assert.equal(await evaluate(`(async()=>{const {authService}= ${auth};authService.endLocal();return (await authService.authenticate('/api/auth/login', {email:'staff@example.invalid',password:'fixture'})).role})()`), role === 'MERCHANDISER' ? 'Merchandiser' : 'Store Admin');
  };
  const contactValues = ['Pickup Fixture', '0900000000', 'pickup@example.test', '<b>plain</b>'];
  const customerInformation = `document.querySelector('section[aria-label="Customer Information"]')`;
  const contactOnPage = () => evaluate(`${JSON.stringify(contactValues)}.filter(value => document.documentElement.textContent.includes(value))`);
  const assertContactHidden = async label => {
    assert.equal(await evaluate(`${customerInformation}.innerText.replace(/\\s+/g, ' ').trim()`),
      'Customer Information Contact details are visible to the Store Admin only.', label);
    assert.equal(await evaluate(`${customerInformation}.querySelectorAll('dl, dt, dd').length`), 0, label);
    assert.deepEqual(await contactOnPage(), [], label);
  };
  await waitFor("performance.getEntriesByType('resource').some(e => new URL(e.name).pathname === '/src/services/authService.ts')", 'auth script loaded');
  await login('MERCHANDISER');
  await navigate('/store/orders');
  await has('Order #320');
  await click('a', 'Next page');
  await has('Order #300');
  await click('a', 'Previous page');
  await has('Order #320');
  await click('a', 'Expired');
  await has('No orders match this status.');
  assert.equal(await evaluate('location.search'), '?status=EXPIRED');
  await evaluate(`document.querySelector('button[aria-label="Refresh orders"]').click()`);
  await has('No orders match this status.');
  await click('a', 'Confirmed');
  await has('Order #320');
  await click('a', 'Next page');
  await has('Order #300');
  assert.equal(await evaluate('location.search'), '?page=1&status=CONFIRMED');
  await evaluate("document.querySelector('a[aria-label=\"View Details for order #300\"]').click()");
  await has('Fixture oranges');
  assert.equal(await evaluate("document.querySelector('h1').textContent"), 'Order #300');
  assert.equal(await evaluate("!!document.querySelector('a[aria-label=\"Back to Store Orders\"] svg.lucide-arrow-left')"), true);
  assert.equal(await evaluate("!!document.querySelector('nav[aria-label=\"Breadcrumb\"]')"), false);
  await assertContactHidden('Merchandiser, order without contact');
  await click('a', 'Store Orders');
  await has('Order #300');
  assert.equal(await evaluate('location.search'), '?page=1&status=CONFIRMED');
  await click('a', 'All orders');
  await has('Order #320');
  await has('Manage and track orders for your store.');
  if (evidence) await mkdir(evidence, { recursive: true });
  for (const width of viewports) {
    await resize(width);
    const tabs = await evaluate(`(() => {
      const nav = document.querySelector('nav[aria-label="Filter orders by status"]');
      const links = [...nav.querySelectorAll('a')];
      const rects = links.map(link => link.getBoundingClientRect());
      const style = getComputedStyle(nav);
      const rightEdge = nav.getBoundingClientRect().right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
      return {
        count: rects.length,
        rows: new Set(rects.map(rect => rect.top)).size,
        uniform: rects.every(rect => Math.abs(rect.width - rects[0].width) < 1 && rect.height === rects[0].height),
        fullWidth: Math.abs(Math.max(...rects.map(rect => rect.right)) - rightEdge) < 1,
        active: getComputedStyle(nav.querySelector('[aria-current="page"]')).backgroundColor,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    })()`);
    assert.deepEqual(tabs, { count: 8, rows: width >= 1024 ? 1 : width >= 640 ? 2 : 4,
      uniform: true, fullWidth: true, active: 'rgb(30, 58, 47)', overflow: false }, `status tabs at ${width}px`);
    const table = await evaluate(`(() => {
      const table = document.querySelector('table[aria-label="Store orders"]');
      const frame = table.parentElement;
      const main = table.closest('main');
      const heading = main.querySelector('h1');
      const mainStyle = getComputedStyle(main);
      const mainBounds = main.getBoundingClientRect();
      const tableBounds = frame.getBoundingClientRect();
      const firstRow = table.tBodies[0].rows[0];
      const layout = getComputedStyle(firstRow).display;
      const cellStyle = getComputedStyle(firstRow.cells[1]);
      return {
        columns: Array.from(table.tHead.rows[0].cells, cell => cell.textContent),
        rowCells: firstRow.cells.length,
        layout,
        compactCards: layout !== 'grid' || cellStyle.paddingTop === '0px' && cellStyle.borderTopWidth === '0px',
        horizontalOverflow: frame.scrollWidth > frame.clientWidth,
        aligned: Math.abs(heading.getBoundingClientRect().left - tableBounds.left) < 1
          && Math.abs(tableBounds.left - mainBounds.left - parseFloat(mainStyle.paddingLeft)) < 1
          && Math.abs(mainBounds.right - tableBounds.right - parseFloat(mainStyle.paddingRight)) < 1,
      };
    })()`);
    assert.deepEqual(table, { columns: ['Order', 'Date placed', 'Order status', 'Payment', 'Total', 'Action'],
      rowCells: 6, layout: width >= 1024 ? 'table-row' : 'grid', compactCards: true, horizontalOverflow: false, aligned: true }, `orders table at ${width}px`);
    if (evidence && [390, 1440].includes(width)) {
      const screenshot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(join(evidence, `staff-orders-fixture-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
  }
  state.nextRead = 'error';
  await evaluate("document.querySelector('a[aria-label=\"View Details for order #320\"]').click()");
  await has('Could not reach Store orders.');
  await click('button', 'Retry loading');
  await has('Fixture oranges');
  await assertContactHidden('Merchandiser, order with contact');
  await has('18.000 ₫');
  const paymentSummary = "[...document.querySelectorAll('section')].find(section => section.querySelector('h3')?.textContent === 'Payment Summary')";
  const paymentRows = await evaluate(`${paymentSummary}.querySelector('dl').innerText.replace(/\\s+/g, ' ').trim()`);
  assert.equal(paymentRows, 'Payment method — Before discount 20.000 ₫ Discount 2.000 ₫ Order total 18.000 ₫ Paid 18.000 ₫');
  assert.equal(await evaluate(`Boolean(${paymentSummary}.querySelector('.rounded-full'))`), false, 'summary does not show a payment status badge');
  await assertProgress('Confirmed', 0);
  assert.equal(await evaluate(`Boolean(${el('button', 'Start preparing')})`), false);
  await login('STORE_ADMIN');
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await has('Fixture oranges');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('section[aria-label="Customer Information"] dd'), field => field.textContent)`),
    ['Pickup Fixture', '0900000000', 'pickup@example.test', '<b>plain</b>', 'In-store collection']);
  // The same tab changes to another role while the Store Admin has the contact on screen.
  let openGate;
  state.readGate = new Promise(resolve => { openGate = resolve; });
  await login('MERCHANDISER');
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await has('Loading order…');
  assert.deepEqual(await contactOnPage(), [], 'no earlier contact while the next account loads the order');
  state.readGate = undefined;
  openGate();
  await has('Fixture oranges');
  await assertContactHidden('Merchandiser after a Store Admin in the same tab');
  state.contactForAll = true;
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await has('Fixture oranges');
  await assertContactHidden('Merchandiser, backend that still sends contact');
  state.contactForAll = false;
  // One account whose role changes in place, without a sign-out in between.
  await login('STORE_ADMIN');
  await navigate('/store/orders?order=320');
  await has('Pickup Fixture');
  state.role = 'MERCHANDISER';
  await evaluate(`(async()=>{const {authService}= ${auth};await authService.authenticate('/api/auth/login', {email:'staff@example.invalid',password:'fixture'})})()`);
  await has('Contact details are visible to the Store Admin only.');
  await has('Fixture oranges');
  await assertContactHidden('the same account after its role changed');
  await login('STORE_ADMIN');
  await navigate('/store/orders');
  await navigate('/store/orders?order=300');
  await has('Fixture oranges');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('section[aria-label="Customer Information"] dl > div'),
    field => [field.querySelector('dt').textContent, field.querySelector('dd').textContent])`),
  [['Recipient', '—'], ['Phone number', '—'], ['Email', '—'], ['Note', '—'], ['Pickup at store', '—']], 'Store Admin sees placeholders for an old order');
  await navigate('/store/orders?order=320');
  await has('Pickup Fixture');
  const before = state.reads;
  await click('button', 'Start preparing');
  await has('This order changed.');
  await waitFor(`Boolean(${el('button', 'Start preparing')})`, 'the authoritative order was reloaded');
  assert.equal(state.reads, before + 1);
  assert.equal(state.writes.length, 1, '409 must not replay the write');
  await click('button', 'Start preparing');
  await has('Order updated to PREPARING.');
  await assertProgress('Preparing', 1);
  assert.notEqual(state.writes[0].key, state.writes[1].key);
  state.nextWrite = 'network';
  await click('button', 'Mark ready');
  await has('Could not reach Store orders.');
  await click('button', 'Mark ready');
  await has('Order updated to READY.');
  await assertProgress('Ready', 2);
  assert.equal(state.writes[2].key, state.writes[3].key);
  await login('MERCHANDISER');
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await assertProgress('Ready', 2);
  assert.equal(await evaluate(`Boolean(${el('button', 'Complete order')})`), false);
  await navigate('/store/orders?order=999');
  await has('Order not found.');
  await login('STORE_ADMIN');
  await navigate('/store/orders?order=320');
  await click('button', 'Complete order');
  await has('Order updated to COMPLETED.');
  await assertProgress('Completed', 3);
  const futureHold = new Date(Date.now() + 24 * 60 * 60_000);
  futureHold.setUTCHours(11, 34, 0, 0);
  state.order = { ...state.order, fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID',
    paymentMethod: 'PAY_AT_PICKUP', version: 0, expiresAt: futureHold.toISOString() };
  await login('MERCHANDISER');
  await navigate('/store/orders');
  await has('Pay at pickup');
  await navigate('/store/orders?order=320');
  await assertProgress('New order', 0);
  await has('Reserved until 18:34');
  assert.match(await evaluate(`${paymentSummary}.querySelector('dl').innerText`), /Pay at pickup/);
  assert.equal(await evaluate(`Boolean(${el('button', 'Start preparing')})`), false);
  assert.equal(await evaluate(`Boolean(${el('button', 'Cancel order')})`), false);
  await login('STORE_ADMIN');
  await navigate('/store/orders');
  await has('Accept before');
  await navigate('/store/orders?order=320');
  await has('Accept before 18:34');
  const holdTime = `document.querySelector('time[datetime="${futureHold.toISOString()}"]')`;
  assert.equal(await evaluate(`${holdTime}.closest('p').textContent`), 'Accept before 18:34');
  assert.equal(await evaluate(`Boolean(${holdTime}.closest('p').querySelector('svg.lucide-clock'))`), true);
  for (const width of [320, 390, 1440]) {
    await resize(width);
    assert.equal(await evaluate(`(() => {
      const hold = ${holdTime}.closest('p');
      const created = hold.closest('header').querySelector('time');
      const holdStyle = getComputedStyle(hold);
      const progressStyle = getComputedStyle(document.querySelector('${progress}').parentElement);
      return Math.abs(hold.offsetTop - created.offsetTop) <= 1
        && holdStyle.backgroundColor === 'rgba(0, 0, 0, 0)'
        && holdStyle.borderTopWidth === '0px'
        && parseFloat(progressStyle.paddingTop) <= 12;
    })()`), true, `inline reservation and compact progress at ${width}px`);
  }
  assert.equal(await evaluate(`(() => {
    const cancel = ${el('button', 'Cancel order')};
    const primary = ${el('button', 'Start preparing')};
    return cancel.nextElementSibling === primary && cancel.offsetTop === primary.offsetTop && cancel.offsetLeft < primary.offsetLeft;
  })()`), true);
  const pickupWrites = state.writes.length;
  await click('button', 'Cancel order');
  await has('Cancel order #320?');
  assert.equal(await evaluate('!!document.querySelector("dialog[open]")'), true);
  await click('button', 'Keep order');
  assert.equal(state.writes.length, pickupWrites);
  await click('button', 'Start preparing');
  await has('Order updated to PREPARING.');
  assert.equal(await evaluate(`Boolean(${holdTime})`), false);
  await click('button', 'Mark ready');
  await has('Order updated to READY.');
  await click('button', 'Collect payment & complete');
  await has('Amount to collect');
  assert.equal(await evaluate('!!document.querySelector("dialog[open]")'), true);
  assert.equal(state.writes.length, pickupWrites + 2, 'opening the confirmation must not update the order');
  await click('button', 'Not yet');
  assert.equal(state.writes.length, pickupWrites + 2, 'canceling the confirmation must not update the order');
  await click('button', 'Collect payment & complete');
  await click('button', 'Confirm payment and complete');
  await has('Payment and pickup confirmed.');
  assert.equal(state.writes.length, pickupWrites + 3);
  assert.equal(state.writes.at(-1).expectedVersion, 2);
  assert.equal(state.order.paymentStatus, 'PAID');
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Manual refund\"]')"), false, 'paid orders no longer expose manual refund');
  for (const width of viewports) {
    await resize(width);
    assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'), `No page overflow at ${width}px`);
    assert(await evaluate(`(() => {
      const customer = document.querySelector('section[aria-label="Customer Information"]');
      const [recipient, phone, email, note, pickup] = [...customer.querySelector('dl').children].map(field => field.getBoundingClientRect());
      const progress = document.querySelector('ol[aria-label="Order progress"]').getBoundingClientRect();
      const items = document.querySelector('ul[aria-label="Recorded order items"]').getBoundingClientRect();
      return recipient.top === phone.top && phone.top === email.top
        && Math.abs(recipient.width - phone.width) < 1 && Math.abs(phone.width - email.width) < 1
        && note.top > email.bottom && note.left === recipient.left && note.right === email.right
        && pickup.top > note.bottom && pickup.left === recipient.left && pickup.right === email.right
        && progress.bottom < customer.getBoundingClientRect().top && customer.getBoundingClientRect().bottom < items.top
        && JSON.stringify(Array.from(customer.querySelectorAll('dd'), value => value.textContent))
          === JSON.stringify(['Pickup Fixture', '0900000000', 'pickup@example.test', '<b>plain</b>', 'In-store collection']);
    })()`), `Customer Information layout and contact at ${width}px`);
    assert(await evaluate(`(() => {
      const items = document.querySelector('ul[aria-label="Recorded order items"]').closest('section');
      const [left, right] = [items, items.nextElementSibling].map(section => section.getBoundingClientRect());
      const amounts = [...items.nextElementSibling.querySelectorAll('dd')];
      const amountsAligned = amounts.every(amount => getComputedStyle(amount).textAlign === 'right'
        && Math.abs(amount.getBoundingClientRect().right - amounts[0].getBoundingClientRect().right) < 1);
      const total = amounts.find(amount => amount.previousElementSibling.textContent === 'Order total');
      const circles = [...document.querySelectorAll('${progress} li')].map(step => step.querySelector('.rounded-full').getBoundingClientRect());
      return amountsAligned && getComputedStyle(total.parentElement).backgroundColor === 'rgb(237, 245, 240)'
        && circles.every(circle => circle.top === circles[0].top && circle.width === circle.height)
        && (innerWidth < 1024 ? right.top >= left.bottom : right.top === left.top && Math.abs(left.width / (left.width + right.width) - 0.65) < 0.01);
    })()`), `Horizontal progress and responsive order summary at ${width}px`);
    if (evidence) {
      const screenshot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await writeFile(join(evidence, `staff-order-detail-fixture-${width}.png`), Buffer.from(screenshot.data, 'base64'));
    }
  }
  state.order = { ...state.order, paymentStatus: 'PARTIALLY_REFUNDED' };
  await navigate('/store/orders');
  await has('Partially refunded');
  await navigate('/store/orders?order=320');
  await has('Payment Summary');
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Manual refund\"]')"), false, 'historical partial refunds do not expose manual refund');
  state.order = { ...state.order, fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID',
    paidAmount: 0, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() };
  await navigate('/store/orders');
  await has('Order #320');
  await navigate('/store/orders?order=320');
  await click('button', 'Cancel order');
  await has('Cancel order #320?');
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog[open] button')]
    .find(button => button.getClientRects().length && button.textContent.trim() === 'Cancel order')?.disabled`), true);
  await evaluate(`(() => { const select = document.querySelector('dialog select'); select.value = 'OUT_OF_STOCK'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await click('dialog button', 'Cancel order');
  await has('Order cancelled. Reserved items were released.');
  await assertProgress('Cancelled', 1);
  assert.equal(state.writes.at(-1).status, 'CANCELLED');
  assert.equal(await evaluate('!!document.querySelector("dialog[open]")'), false);
  const reservationReads = state.reads;
  state.order = { ...state.order, fulfillmentStatus: 'PENDING_PAYMENT', expiresAt: new Date(Date.now() + 3500).toISOString() };
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await has('Accept before');
  const refreshOrder = `document.querySelector('header button[aria-label="Refresh order"]')`;
  const releaseRead = Promise.withResolvers();
  state.readGate = releaseRead.promise;
  await has('Reservation expired');
  await waitFor(`${refreshOrder}?.disabled && ${refreshOrder}.getAttribute('aria-busy') === 'true'`, 'auto-refresh loading state');
  assert.equal(await evaluate(`${refreshOrder}.title`), 'Refreshing order');
  assert.equal(await evaluate("document.querySelector('header [role=status]').querySelector('svg.lucide-clock-alert') !== null"), true);
  for (const width of [320, 390, 1440]) {
    await resize(width);
    assert.equal(await evaluate(`(() => {
      const header = ${refreshOrder}.closest('header');
      const expired = header.querySelector('[role=status]');
      const placed = header.querySelector('time');
      return Math.abs(expired.offsetTop - placed.offsetTop) <= 1
        && Math.abs(${refreshOrder}.getBoundingClientRect().right - header.getBoundingClientRect().right) < 1;
    })()`), true, `expired reservation shares the date row and Refresh stays right at ${width}px`);
  }
  await assertProgress('New order', 0);
  assert.equal(await evaluate("document.querySelector('header h1').nextElementSibling.textContent"), 'New order');
  assert.equal(await evaluate(`Boolean(${el('button', 'Cancel order')}) || Boolean(${el('button', 'Start preparing')})`), false);
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Store order detail\"]').innerText.includes('Accept before')"), false);
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Store order detail\"]').innerText.includes(\"This order's hold has expired\")"), false);
  state.readGate = undefined;
  releaseRead.resolve();
  await waitFor(`${refreshOrder} && !${refreshOrder}.disabled`, 'auto-refresh settled');
  await has('Reservation expired');
  await assertProgress('New order', 0);
  await sleep(300);
  assert.equal(state.reads, reservationReads + 2, 'one initial read and one expiry recheck, even if Backend still returns pending');
  state.order.fulfillmentStatus = 'EXPIRED';
  assert.equal(await evaluate(`${refreshOrder}.title`), 'Refresh order');
  await evaluate(`${refreshOrder}.click()`);
  await assertProgress('Expired', 1);
  await has('Reservation expired');
  assert.equal(await evaluate("document.querySelector('header h1').nextElementSibling.textContent"), 'Expired');
  assert.equal(state.reads, reservationReads + 3, 'manual refresh reads the Backend-confirmed status');

  state.order = { ...state.order, paymentMethod: 'SEPAY_TRANSFER', paymentStatus: 'UNPAID',
    fulfillmentStatus: 'PENDING_PAYMENT', expiresAt: futureHold.toISOString() };
  await navigate('/store/orders');
  await has('SePay · Unpaid');
  await navigate('/store/orders?order=320');
  await has('Awaiting bank transfer');
  assert.match(await evaluate(`${paymentSummary}.querySelector('dl').innerText`), /SePay transfer/);
  assert.equal(await evaluate(`Boolean(${el('button', 'Start preparing')})`), false);
  assert.equal(await evaluate(`Boolean(${el('button', 'Cancel order')})`), true);
  await login('MERCHANDISER');
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await has('Awaiting bank transfer');
  assert.equal(await evaluate(`Boolean(${el('button', 'Cancel order')})`), false);
  await login('STORE_ADMIN');
  await navigate('/store/orders');
  await navigate('/store/orders?order=320');
  await has('Awaiting bank transfer');
  state.order = { ...state.order, fulfillmentStatus: 'CONFIRMED', paymentStatus: 'PAID', version: state.order.version + 1 };
  await evaluate(`${refreshOrder}.click()`);
  await assertProgress('Confirmed', 0);
  await click('button', 'Start preparing');
  await assertProgress('Preparing', 1);
  await click('button', 'Mark ready');
  await assertProgress('Ready', 2);
  assert.equal(await evaluate(`Boolean(${el('button', 'Collect payment & complete')})`), false);
  await click('button', 'Complete order');
  await assertProgress('Completed', 3);
  assert.equal(await evaluate('!!document.querySelector("dialog[open]")'), false);
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Manual refund\"]')"), false);
  assert.deepEqual(browserErrors, []);
  console.log('PASS fixture: pickup and SePay fulfillment, Order Details roles, reservation expiry, payment summary, hidden refund form and responsive F12 regression at 320–1440px.');
} finally {
  ws?.close();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    chrome.kill();
    await chromeExited;
  }
  await rm(profile, { recursive: true, force: true, maxRetries: 4 });
}
