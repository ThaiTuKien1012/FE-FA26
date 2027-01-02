// Start the web server with VITE_PASPM_BANK_TRANSFER=true: without it the payment operations page does not exist.
// Run with PASPM_TEST_ORIGIN=http://127.0.0.1:<vite-port> node tests/f12.payment-operations.browser.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN;
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+$/);
const profile = await mkdtemp(join(tmpdir(), 'paspm-f12-payments-'));
const chrome = spawn(process.env.SESSION_TEST_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore', windowsHide: true });
const chromeExited = once(chrome, 'exit');
let ws, nextId = 0;
const pending = new Map();
const errors = [];
const state = { role: 'STORE_ADMIN', account: { configured: false, bankCode: null, accountNumber: null, accountName: null, version: 0 },
  storeEvent: 'MANUAL_REVIEW', systemEvent: 'MANUAL_REVIEW', writes: [] };

function call(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 12000);
    pending.set(id, message => { clearTimeout(timer); message.error ? reject(new Error(message.error.message)) : resolve(message.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description ?? expression);
  return result.result.value;
}
async function waitFor(expression, label) {
  for (let end = Date.now() + 10000; Date.now() < end; await sleep(50)) if (await evaluate(expression)) return;
  process.stderr.write(JSON.stringify({ body: await evaluate('document.body.innerText.slice(-1200)'), errors, writes: state.writes }) + '\n');
  throw new Error(`UI timeout: ${label}`);
}
const has = value => waitFor(`document.body.innerText.includes(${JSON.stringify(value)})`, value);
const el = (selector, label) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(el=>el.getClientRects().length&&!el.disabled&&el.textContent.trim()===${JSON.stringify(label)})`;
async function click(selector, label) { await waitFor(`Boolean(${el(selector, label)})`, label); await evaluate(`${el(selector, label)}.click()`); }
async function fill(selector, value) {
  await waitFor(`Boolean(document.querySelector(${JSON.stringify(selector)}))`, selector);
  await evaluate(`(()=>{const element=document.querySelector(${JSON.stringify(selector)});const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(value)});element.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.origin !== origin) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
  const path = url.pathname, method = request.method;
  let data = {}, status = 200;
  if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') data = { unreadCount: 0 };
  else if (path === '/api/auth/login') data = { accessToken: 'fixture', tokenType: 'Bearer', expiresIn: 3600, csrfToken: 'fixture' };
  else if (path === '/api/auth/me') data = { userId: 1, storeId: state.role === 'STORE_ADMIN' ? 2 : null, name: 'Fixture Staff', email: 'staff@example.invalid', status: 'ACTIVE', roleCode: state.role, emailVerified: true };
  else if (path === '/api/storefront/stores') data = state.role === 'END_CUSTOMER'
    ? [{ storeSlug: 'qa-shop', name: 'Fixture Shop', iconUrl: null, bannerUrl: null }] : [];
  // The customer header also shows the number of products in the cart.
  else if (path === '/api/storefront/qa-shop/cart') data = { store: { storeSlug: 'qa-shop', name: 'Fixture Shop', iconUrl: null, bannerUrl: null },
    cartId: null, currency: 'VND', version: 0, totalQuantity: 0, items: [], subtotal: 0, savings: 0 };
  else if (path === '/api/storefront/qa-shop/products') data = { items: [], page: 0, pageSize: 20, totalElements: 0 };
  else if (path === '/api/storefront/qa-shop/home') data = {
    store: { storeSlug: 'qa-shop', name: 'Fixture Shop', iconUrl: null, bannerUrl: null },
    campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [], catalog: [], highlights: [],
  };
  else if (path === '/api/storefront/qa-shop/checkout/orders/17') data = {
    orderId: 17, fulfillmentStatus: 'READY', paymentStatus: 'UNPAID', currency: 'VND', subtotal: 10000,
    savings: 0, totalAmount: 10000, paidAmount: 0, createdAt: '2026-12-24T00:00:00Z',
    expiresAt: '2026-12-24T00:15:00Z', version: 2,
    items: [{ productId: 5, name: 'Fixture item', quantity: 1, unitPrice: 10000, discountAmount: 0, lineTotal: 10000 }],
  };
  else if (path === '/api/storefront/qa-shop/checkout/orders/17/payment') data = {
    orderId: 17, paymentStatus: 'UNPAID', attemptStatus: null, bankCode: null, accountNumber: null,
    accountName: null, amount: null, transferReference: null, transferDescription: null, createdAt: null, expiresAt: null,
  };
  else if (path === '/api/system/stores') data = { content: [], totalElements: 0, totalPages: 0 };
  else if (path === '/api/system/mining/config') data = {};
  else if (path === '/api/store/payments/sepay/account') {
    if (method === 'PUT') {
      assert.equal(state.role, 'STORE_ADMIN');
      assert.deepEqual(Object.keys(JSON.parse(request.postData)).sort(), ['accountName', 'accountNumber', 'bankCode']);
      state.account = { ...JSON.parse(request.postData), configured: true, version: 1 };
      state.writes.push('account');
    }
    data = state.account;
  } else if (path === '/api/store/payments/reconciliation' || path === '/api/system/payments/reconciliation') {
    const system = path.startsWith('/api/system/');
    assert.equal(state.role, system ? 'SYSTEM_ADMIN' : 'STORE_ADMIN');
    data = [{ eventId: system ? 18 : 17, status: system ? state.systemEvent : state.storeEvent,
      direction: 'IN', amount: 10000, receivedAt: '2026-12-24T00:00:00Z', transferReference: 'FIXTURE' }];
  } else if (path === '/api/store/payments/reconciliation/17/resolve' || path === '/api/system/payments/reconciliation/18/resolve') {
    const system = path.startsWith('/api/system/');
    const body = JSON.parse(request.postData);
    assert.deepEqual(Object.keys(body).sort(), ['reason', 'resolution']);
    assert.equal(body.resolution, 'ACKNOWLEDGED');
    assert.match(Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'idempotency-key')?.[1], /^[a-f0-9-]{36}$/);
    state.writes.push(system ? 'system-resolution' : 'store-resolution');
    if (system) state.systemEvent = 'RESOLVED'; else state.storeEvent = 'RESOLVED';
    data = null;
  } else { errors.push(`Unexpected API ${method} ${path}`); status = 500; }
  return call('Fetch.fulfillRequest', { requestId, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(data)).toString('base64') });
}

try {
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await Promise.race([once(ws, 'open'), once(ws, 'error').then(() => { throw new Error('Chrome connection failed'); })]);
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) { pending.get(message.id)?.(message); pending.delete(message.id); }
    else if (message.method === 'Fetch.requestPaused') void fixture(message.params).catch(error => {
      if (error.message !== 'Invalid InterceptionId.') errors.push(error.message);
      return call('Fetch.failRequest', { requestId: message.params.requestId, errorReason: 'Failed' }).catch(() => {});
    });
  });
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Page.navigate', { url: origin + '/login' });
  await waitFor("performance.getEntriesByType('resource').some(e => new URL(e.name).pathname === '/src/services/authService.ts')", 'auth script');
  assert(await evaluate("(async()=>(await import('/src/config/features.ts')).BANK_TRANSFER_ENABLED)()"),
    'Payment operations are off on this web server. Start it with VITE_PASPM_BANK_TRANSFER=true and run this script again.');
  const auth = "await import(performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/services/authService.ts').name)";
  const login = async role => {
    state.role = role;
    await evaluate(`(async()=>{const {authService}=${auth};authService.endLocal();return (await authService.authenticate('/api/auth/login',{email:'staff@example.invalid',password:'fixture'})).role})()`);
  };
  const navigate = path => evaluate(`history.pushState({},'',${JSON.stringify(path)});dispatchEvent(new PopStateEvent('popstate'))`);
  await login('STORE_ADMIN');
  await navigate('/payments/operations');
  await has('No receiving account is configured.');
  await fill('input[maxlength="32"]', 'VCB');
  await fill('input[maxlength="64"]', '123');
  await fill('input[maxlength="160"]', 'Fixture Store');
  await click('button', 'Save account');
  await has('Receiving account saved.');
  await click('button', 'Record decision');
  await fill('textarea', 'Checked');
  await click('button', 'Confirm decision');
  await has('Decision recorded.');
  await has('Event #17 · RESOLVED');
  await login('SYSTEM_ADMIN');
  await navigate('/payments/operations');
  await has('Events not assigned to a Store.');
  assert.equal(await evaluate(`Boolean(${el('button', 'Save account')})`), false);
  await click('button', 'Record decision');
  await fill('textarea', 'Checked');
  await click('button', 'Confirm decision');
  await has('Decision recorded.');
  await has('Event #18 · RESOLVED');
  await login('END_CUSTOMER');
  await navigate('/orders?store=qa-shop&order=17');
  await has('Payment status');
  await has('Fixture item');
  await click('button', 'Refresh status');
  await has('Payment status');
  assert.deepEqual(state.writes, ['account', 'store-resolution', 'system-resolution']);
  assert.deepEqual(errors, []);
  console.log('PASS fixture: Store account update, Store and System reconciliation, customer payment read, role-scoped screens.');
} finally {
  ws?.close();
  if (chrome.exitCode === null && chrome.signalCode === null) { chrome.kill(); await chromeExited; }
  await rm(profile, { recursive: true, force: true, maxRetries: 4 });
}
