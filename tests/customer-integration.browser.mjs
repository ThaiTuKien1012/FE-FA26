// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN) and CUSTOMER_TEST_CHROME set to Chrome's executable.
// Browser fixture for the parts working together: sign-in returns, Store directory to order detail for the
// shopper and the Store, Checkout during a slow cart update, and retrying an order whose result is unknown.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-integration-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class CDP {
  id = 0; pending = new Map(); handlers = new Map();
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        message.error ? pending.reject(new Error(message.error.message)) : pending.resolve(message.result);
      } else for (const handler of this.handlers.get(message.method) || []) void handler(message.params);
    });
  }
  on(method, handler) { this.handlers.set(method, [...this.handlers.get(method) || [], handler]); }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
      this.pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const value = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
    return value.result?.value;
  }
}

// Server state. Orders are kept by Idempotency-Key, and creating one empties the cart, as the backend does.
const store = { storeSlug: 'demo-a', name: 'Demo Store A', industry: 'FOOD_BEVERAGE', iconUrl: null, bannerUrl: null };
const bread = { productId: 11, name: 'Bread', description: null, imageUrl: null, unit: 'loaf', sellingPrice: 42000,
  category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' };
const contact = { fullName: 'Pickup Person', phone: '+84 912 345 678', email: 'pickup@example.test', note: 'Ring the bell' };
let quantity = 1, version = 1, unavailable = false, getDelay = 0, writeDelay = 0, dropBefore = 0, loseResponse = 0;
let listGate; // While set, the order list waits for it.
let signedIn = false, role = 'END_CUSTOMER';
const quotes = new Map(), orders = new Map(), orderWrites = [], unexpected = [], errors = [];

const line = () => ({ itemId: 1, productId: 11, name: 'Bread', imageUrl: null, unit: 'loaf', quantity, unitPrice: 42000,
  lineTotal: quantity * 42000, state: unavailable ? 'OUT_OF_STOCK' : 'AVAILABLE' });
const cartView = () => ({ cartId: 1, store, version, currency: 'VND', updatedAt: null, items: quantity ? [line()] : [], subtotal: quantity * 42000 });
const summary = order => ({ orderId: order.orderId, version: 1, paymentMethod: order.method ?? 'PAY_AT_PICKUP', fulfillmentStatus: 'PENDING_PAYMENT',
  paymentStatus: 'UNPAID', totalAmount: order.total, createdAt: '2026-12-30T03:00:00Z', expiresAt: new Date(Date.now() + 900_000).toISOString() });
const detail = order => ({ ...summary(order), ...order.changed, currency: 'VND', subtotal: order.total, savings: 0, paidAmount: 0, items: order.items, contact: order.contact });
const orderById = id => [...orders.values()].find(order => order.orderId === Number(id));

async function respond({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  const header = name => Object.entries(request.headers).find(([key]) => key.toLowerCase() === name)?.[1];
  const storefront = path.startsWith('/api/storefront/demo-a') ? path.slice('/api/storefront/demo-a'.length) : null;
  let body, status = 200;
  const cookies = [];
  if (path === '/api/auth/login') {
    role = JSON.parse(request.postData).email.startsWith('staff') ? 'STORE_ADMIN' : 'END_CUSTOMER';
    signedIn = true;
    cookies.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' });
    body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  } else if (path === '/api/auth/refresh') {
    if (signedIn) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
    else { status = 401; body = { error: 'Signed out' }; }
  } else if (path === '/api/auth/logout') { signedIn = false; body = {}; }
  else if (path === '/api/auth/me') body = { userId: role === 'STORE_ADMIN' ? 1 : 12, storeId: role === 'STORE_ADMIN' ? 2 : null,
    name: role === 'STORE_ADMIN' ? 'Fixture Staff' : 'Customer Fixture', email: 'fixture@example.invalid', roleCode: role, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/storefront/stores') body = [store];
  else if (request.method === 'GET' && /^\/api\/storefront\/demo-[ab]\/(category-shelves|(cart|products\/\d+)\/(category-shelf|related-products))$/.test(path)) body = [];
  else if (storefront === '/home') body = { store, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [],
    catalog: [{ categoryId: 1, name: 'Food', products: [bread] }], highlights: [] };
  else if (storefront === '/products') body = { items: [bread], page: 0, pageSize: Number(url.searchParams.get('pageSize')) || 20, totalElements: 1 };
  else if (storefront === '/products/11') body = bread;
  else if (storefront === '/suggestions') body = { viewed: [], forYou: [], buyAgain: [] };
  else if (storefront === '/interactions') body = {};
  else if (storefront === '/cart' && request.method === 'GET') { await sleep(getDelay); body = cartView(); }
  else if (storefront === '/cart/items' && request.method === 'POST') { quantity += JSON.parse(request.postData).quantity; version++; body = cartView(); }
  else if (storefront === '/cart/items/1' && request.method === 'PATCH') {
    await sleep(writeDelay);
    quantity = JSON.parse(request.postData).quantity; version++; body = cartView();
  } else if (storefront === '/checkout/payment-methods') body = ['PAY_AT_PICKUP'];
  else if (storefront === '/checkout/quotes') {
    const quoteId = 101 + quotes.size; // A number, as the backend sends int64 ids.
    const quote = { quoteId, cartVersion: version, expiresAt: new Date(Date.now() + 300_000).toISOString(), currency: 'VND',
      items: [{ productId: 11, name: 'Bread', quantity, unitPrice: 42000, discountAmount: 0, lineTotal: quantity * 42000 }],
      subtotal: quantity * 42000, savings: 0, totalAmount: quantity * 42000 };
    quotes.set(String(quoteId), quote);
    body = quote;
  } else if (storefront === '/checkout/orders' && request.method === 'POST') {
    const key = header('idempotency-key'), payload = JSON.parse(request.postData);
    orderWrites.push({ key, payload });
    if (dropBefore) { dropBefore--; return page.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' }); }
    let order = orders.get(key);
    const quote = quotes.get(String(payload.quoteId));
    if (!order && quote.cartVersion !== version) { status = 409; body = { code: 'CHECKOUT_QUOTE_STALE' }; }
    else {
      if (!order) {
        order = { orderId: 17 + orders.size, contact: payload.contact, items: quote.items, total: quote.totalAmount };
        orders.set(key, order);
        quantity = 0; version++;
      }
      if (loseResponse) { loseResponse--; return page.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' }); }
      body = detail(order);
    }
  } else if (storefront === '/checkout/orders/19/cancel' && request.method === 'POST') {
    const order = orderById(19);
    order.changed = { version: 2, fulfillmentStatus: 'CANCELLED' };
    body = detail(order);
  } else if (storefront === '/checkout/orders') { await listGate; body = [...orders.values()].map(summary); }
  else if (/^\/checkout\/orders\/\d+$/.test(storefront ?? '')) body = detail(orderById(storefront.split('/').pop()));
  else if (/^\/checkout\/orders\/\d+\/payment$/.test(storefront ?? '')) {
    const order = orderById(storefront.split('/')[3]);
    if (order.method) body = { orderId: order.orderId, paymentMethod: order.method, paymentStatus: order.paid ? 'PAID' : 'UNPAID',
      fulfillmentStatus: order.paid ? 'CONFIRMED' : 'PENDING_PAYMENT', attemptStatus: order.paid ? 'PAID' : 'PENDING', qrUrl: null,
      bankCode: 'MB', accountNumber: '0000000000', accountName: 'FICTIONAL TEST', amount: order.total, transferDescription: 'DEMO20',
      transferReference: 'DEMO20', createdAt: null, expiresAt: new Date(Date.now() + 900_000).toISOString() };
    else body = { orderId: order.orderId, paymentMethod: 'PAY_AT_PICKUP', paymentStatus: 'UNPAID', fulfillmentStatus: 'PENDING_PAYMENT', attemptStatus: null,
      qrUrl: null, bankCode: null, accountNumber: null, accountName: null, amount: order.total, transferDescription: null, transferReference: null,
      createdAt: null, expiresAt: null };
  } else if (path === '/api/store/profile') body = { storeId: 2, name: store.name, slug: store.storeSlug, status: 'ACTIVE', address: null, phone: null, iconUrl: null, bannerUrl: null, version: 1 };
  else if (path === '/api/products') body = { content: [], totalElements: 0, totalPages: 0 };
  else if (path === '/api/categories') body = [];
  else if (path === '/api/utility/config') body = {};
  else if (path === '/api/store/orders') body = [...orders.values()].map(summary);
  else if (/^\/api\/store\/orders\/\d+$/.test(path)) body = detail(orderById(path.split('/').pop()));
  if (request.method === 'GET' && path === '/api/notifications/unread-count') body = { unreadCount: 0 }; // the bell
  if (body === undefined) { unexpected.push(`${request.method} ${path}`); status = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, ...cookies], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

let page;
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error(`UI timeout: ${label} ${JSON.stringify({ unexpected, at: await page.evaluate('location.pathname + location.search'),
    text: await page.evaluate('document.body.innerText.slice(0, 900)') })}`);
}
const q = value => JSON.stringify(value);
const at = path => `location.pathname + location.search === ${q(path)}`;
const click = expression => page.evaluate(`(${expression}).click()`);
const $ = selector => `document.querySelector(${q(selector)})`;
const button = (scope, text) => `[...document.querySelectorAll(${q(scope + ' button')})].find(el => el.innerText.trim() === ${q(text)})`;
const go = async path => { await page.call('Page.navigate', { url: origin + path }); await until('document.readyState === "complete"', 'load ' + path); };
const directory = '!!document.querySelector("#directory-title") && !!document.querySelector(".customer-directory-card")';
const account = '!!document.querySelector("[aria-label=\\"Account menu\\"]")';
const fill = values => page.evaluate(`Object.entries(${q(values)}).forEach(([name, value]) => {
  const field = document.querySelector('.checkout-contact [name="' + name + '"]');
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
})`);
const typed = () => page.evaluate('Object.fromEntries([...document.querySelectorAll(".checkout-contact input, .checkout-contact textarea")].map(e => [e.name, e.value]))');
const shot = async name => {
  if (!process.env.PASPM_INTEGRATION_EVIDENCE) return;
  const image = await page.call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(process.env.PASPM_INTEGRATION_EVIDENCE, name + '.png'), Buffer.from(image.data, 'base64'));
};

async function submitSignIn(email) {
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await page.evaluate(`(()=>{for(const [id,value] of [['identifier',${q(email)}],['passcode','Fixture-password-2026!']]){
    const input=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('#identifier').closest('form').requestSubmit();})()`);
  await until(account, 'signed in');
}
async function signOut() {
  await click($('[aria-label="Account menu"]'));
  await until(`!!(${button('body', 'Sign out')})`, 'account menu');
  await click(button('body', 'Sign out'));
  await until('!!document.querySelector(".customer-sign-in") && !document.querySelector("[aria-label=\\"Account menu\\"]")', 'signed out');
}

/** A guest signs in from a page and comes back to it. */
async function signInReturns() {
  for (const [path, trigger, ready] of [
    ['/customer-home', $('.customer-header .customer-sign-in'), directory],
    ['/customer-home?store=demo-a', $('.customer-header .customer-sign-in'), '!!document.querySelector("#home-title")'],
    ['/product/11?store=demo-a', $('.customer-header .customer-sign-in'), '!!document.querySelector(".customer-product-purchase h1")'],
    ['/cart?store=demo-a', $('.customer-cart-signin button'), '!!document.querySelector(".customer-cart-line")'],
  ]) {
    await go(path);
    await until(`!!(${trigger})`, 'guest on ' + path);
    await click(trigger);
    await submitSignIn('fixture@example.invalid');
    await until(`${at(path)} && ${ready}`, 'sign-in returns to ' + path);
    await signOut();
  }
}

/** Directory -> Store -> product -> cart. */
async function shopping() {
  await go('/customer-home');
  await until(directory, 'directory');
  await click($('.customer-header .customer-sign-in'));
  await submitSignIn('fixture@example.invalid');
  await until(`${at('/customer-home')} && ${directory}`, 'signed in on the directory');
  await click($('.customer-directory-card'));
  await until(`${at('/customer-home?store=demo-a')} && !!document.querySelector("#fm-products .fm-product h3 button")`, 'Store home');
  await click($('#fm-products .fm-product h3 button'));
  await until(`${at('/product/11?store=demo-a')} && !!document.querySelector(".customer-product-purchase h1")`, 'product page');
  await sleep(300);
  const product = await page.evaluate(`(() => {
    const box = document.querySelector('.customer-product-gallery').getBoundingClientRect();
    const back = document.querySelector('.customer-product-back');
    return { width: Math.round(box.width), height: Math.round(box.height), bottom: Math.round(box.bottom), back: back?.getAttribute('aria-label'),
      crumbs: [...document.querySelectorAll('.customer-product-breadcrumb button')].map(el => el.innerText.trim()), scrollY };
  })()`);
  await shot('product-1280x680');
  process.stdout.write(`PRODUCT 1280x680 ${JSON.stringify(product)}\n`);
  assert.equal(product.back, 'Back to Demo Store A', 'back button');
  assert.deepEqual(product.crumbs, ['', 'Home', 'Demo Store A'], 'back, Home and Store buttons');
  assert.ok(product.width * 4 === product.height * 5 && product.width <= 440 && product.width >= 300, '5:4 food picture of at most 440px');
  assert.ok(product.scrollY === 0 && product.bottom <= 680, 'the whole picture fits without scrolling');
  await until('!document.querySelector(".customer-product-add").disabled', 'cart ready');
  await click($('.customer-product-add'));
  for (let i = 0; i < 100 && quantity < 2; i++) await sleep(40);
  assert.equal(quantity, 2, 'added to the cart');
  await click($('.customer-product-view-cart'));
  await until(`${at('/cart?store=demo-a')} && !!document.querySelector(".customer-cart-line")`, 'Store cart');
}

const tops = () => page.evaluate(`[scrollY, ...['.customer-cart-title', '.customer-cart-line', '.customer-cart-subtotal', '.customer-checkout-open']
  .map(selector => Math.round(document.querySelector(selector).getBoundingClientRect().top))]`);
const dialogOpen = '!!document.querySelector(".customer-checkout-dialog[open]")';
const checkout = $('.customer-checkout-open');
const confirm = $('.customer-checkout-confirm');
const close = () => click($('[aria-label="Close order review"]'));
const openReview = async () => {
  await click(checkout);
  await until(`${dialogOpen} && !${confirm}.disabled`, 'order review');
};

/** A quantity change is still in flight when Checkout is pressed. */
async function checkoutDuringUpdate() {
  await until(`!${checkout}.disabled`, 'Checkout available');
  await openReview();
  assert.equal(quotes.size, 1);
  await fill(contact);
  await close();
  writeDelay = 1500;
  const plus = $('button[aria-label="Increase quantity of Bread"]');
  await page.evaluate(`${checkout}.scrollIntoView({ block: 'nearest' }); document.activeElement?.blur()`);
  await sleep(300);
  const before = await tops();
  await click(plus);
  await sleep(350);
  assert.equal(await page.evaluate(`${checkout}.getAttribute('aria-disabled') === 'true' && !${checkout}.disabled`), true, 'Checkout keeps its look while updating');
  await click(checkout);
  await sleep(200);
  assert.equal(await page.evaluate(dialogOpen), false, 'no review opens while the cart is being updated');
  assert.equal(quotes.size, 1, 'no quote is asked for while the cart is being updated');
  assert.deepEqual(await tops(), before, 'no page jump while updating');
  await until(`${$('.customer-cart-quantity span')}.textContent === '3' && !${checkout}.hasAttribute('aria-disabled')`, 'quantity updated');
  await sleep(200);
  assert.deepEqual(await tops(), before, 'no page jump after the answer');
  writeDelay = 0;
  await openReview();
  assert.equal(quotes.size, 2, 'the changed cart is quoted again');
  assert.equal(await page.evaluate(`${$('.customer-checkout-grand-total strong')}.textContent`), '126.000 ₫', 'the review shows the new total');
  assert.deepEqual(await typed(), contact, 'typed contact is kept');
}

/** The result of an order is unknown twice: first nothing reached the server, then the answer was lost. */
async function unknownResult() {
  dropBefore = 1;
  await click(confirm);
  await until('document.querySelector(".customer-checkout-dialog").innerText.includes("The order result is unknown")', 'unknown result');
  assert.equal(orders.size, 0);
  await close();
  // The cart then reads as unavailable; the unfinished order can still be opened once the read is done.
  unavailable = true; getDelay = 1200;
  await click($('.customer-cart-items-heading button'));
  await sleep(300);
  await click(checkout);
  await sleep(200);
  assert.equal(await page.evaluate(dialogOpen), false, 'clicks are ignored while the cart is being read');
  await until(`!!document.querySelector('#customer-cart-checkout-blocker') && !${checkout}.disabled && !${checkout}.hasAttribute('aria-disabled')`,
    'an order with an unknown result keeps Checkout available');
  getDelay = 0;
  await click(checkout);
  await until(dialogOpen, 'same review reopens');
  assert.equal(await page.evaluate('document.querySelectorAll(".checkout-contact :disabled").length'), 4, 'contact is locked');
  assert.deepEqual(await typed(), contact);
  unavailable = false;
  loseResponse = 1;
  await click(confirm);
  await until(`!${confirm}.disabled && document.querySelector(".customer-checkout-dialog").innerText.includes("The order result is unknown")`, 'still unknown');
  assert.equal(orders.size, 1, 'the server has the order');
  await close();
  await openReview();
  assert.deepEqual(await typed(), contact);
  await click(confirm);
  await until(`${at('/orders?store=demo-a&order=17')} && document.body.innerText.includes(${q(contact.fullName)})`, 'order detail');
  assert.equal(orderWrites.length, 3);
  assert.equal(new Set(orderWrites.map(write => write.key)).size, 1, 'the same key every time');
  assert.ok(orderWrites[0].key);
  for (const write of orderWrites) assert.deepEqual(write.payload, orderWrites[0].payload, 'the same quote and contact every time');
  assert.deepEqual(orderWrites[0].payload.contact, contact);
  assert.equal(String(orderWrites[0].payload.quoteId), '102', 'the order comes from the new quote, not the old one');
  assert.equal(orders.size, 1, 'one order only');
}

/** The shopper and then the Store see the contact of that order. */
async function orderDetails() {
  const text = await page.evaluate('document.body.innerText');
  for (const value of Object.values(contact)) assert.ok(text.includes(value), 'shopper order detail shows ' + value);
  await shot('shopper-order-detail');
  // Hold a completed response even if the browser aborts the original request.
  for (const id of [18, 19]) orders.set('fixture-' + id, { ...orderById(17), orderId: id });
  await go('/orders?store=demo-a');
  await until("document.querySelectorAll('.customer-orders-row').length === 3", 'three orders');
  await page.evaluate(`(() => {
    const fetch = window.fetch.bind(window);
    window.list = document.querySelector('.customer-orders-list');
    window.fetch = async (...args) => {
      const response = await fetch(...args);
      if (!window.releaseOrder && new URL(response.url).pathname.endsWith('/orders/18')) {
        const copy = new Response(await response.text(), { headers: response.headers });
        await new Promise(resolve => window.releaseOrder = resolve);
        return copy;
      }
      return response;
    };
  })()`);
  const choose = index => click(`document.querySelectorAll('.customer-orders-row a')[${index}]`);
  await choose(1);
  await until("!!window.releaseOrder", 'second detail pending without navigation');
  await choose(2);
  const selected = id => `location.search.includes('order=${id}') && document.activeElement.tagName === 'H2' && document.activeElement.textContent === 'Order #${id}'`;
  await until(selected(19), 'focus on last order');
  await page.evaluate('window.releaseOrder()');
  await sleep(100);
  assert.ok(await page.evaluate(selected(19)), 'late response cannot replace last selection');
  assert.ok(await page.evaluate("window.list.isConnected && document.querySelector('h1').textContent === 'My orders'"));
  await page.evaluate('history.back()');
  await until(selected(18), 'back to second order');
  await page.evaluate('history.forward()');
  await until(selected(19), 'forward to third order');
  const rowStatus = index => `document.querySelectorAll('.customer-orders-row-status')[${index}].querySelector('dd').textContent`;
  assert.equal(await page.evaluate(rowStatus(2)), 'Awaiting pickup');
  await click(button('.customer-orders-details', 'Cancel order'));
  await click(button('dialog[open]', 'Confirm cancellation'));
  await until(rowStatus(2) + " === 'Cancelled'", 'cancellation reflected in history');
  await page.evaluate('window.releaseOrder = null');
  await choose(1);
  await until("!!window.releaseOrder", 'different order delayed');
  assert.equal(await page.evaluate(rowStatus(2)), 'Cancelled', 'history retains cancellation while another order loads');
  await page.evaluate('window.releaseOrder()');
  await until(selected(18), 'another detail loaded');
  assert.equal(await page.evaluate(rowStatus(2)), 'Cancelled');
  await page.evaluate('history.back()');
  await until(selected(19), 'back to cancelled order');
  assert.equal(await page.evaluate(rowStatus(2)), 'Cancelled');
  await choose(1);
  await until(selected(18), 'second order before refresh');
  orderById(18).changed = { version: 2, fulfillmentStatus: 'EXPIRED' };
  await click(button('.customer-orders-details', 'Refresh status'));
  await until(rowStatus(1) + " === 'Expired'", 'refresh reflected in history');
  await choose(0);
  await until(selected(17), 'first order');
  assert.equal(await page.evaluate(rowStatus(1)), 'Expired');
  // Coming back to the tab reads the list again. It answers late, and with the old status of both orders.
  await page.evaluate("window.list = document.querySelector('.customer-orders-list'); null");
  let releaseList;
  listGate = new Promise(resolve => { releaseList = resolve; });
  await sleep(1100); // A refresh within a second of the last one is ignored.
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await sleep(300);
  assert.ok(await page.evaluate("window.list.isConnected && !document.body.innerText.includes('Loading orders')"), 'the list stays while it is read again');
  releaseList();
  listGate = undefined;
  await sleep(300);
  assert.deepEqual(await page.evaluate(`[${rowStatus(1)}, ${rowStatus(2)}]`), ['Expired', 'Cancelled'], 'an older list answer does not replace newer data');
  // A transfer that becomes paid. The order itself still answers with the old status for a while.
  orders.set('fixture-20', { ...orderById(17), orderId: 20, method: 'SEPAY_TRANSFER' });
  await go('/orders?store=demo-a&order=20');
  await until("document.body.innerText.includes('Waiting for payment')", 'transfer waits for payment');
  assert.equal(await page.evaluate(rowStatus(3)), 'Pending payment');
  orderById(20).paid = true;
  await until("document.body.innerText.includes('Payment confirmed.')", 'transfer paid');
  await until(rowStatus(3) + " === 'Confirmed'", 'paid transfer reflected in history');
  await choose(0);
  await until(selected(17), 'another order after the transfer');
  assert.equal(await page.evaluate(rowStatus(3)), 'Confirmed', 'history retains the paid transfer');
  // A changed status belongs to this page of this Store only: a fresh list starts from the server.
  await go('/orders?store=demo-a');
  await until("document.querySelectorAll('.customer-orders-row').length === 4", 'fresh list');
  assert.equal(await page.evaluate(rowStatus(1)), 'Awaiting pickup');
  for (const id of [18, 19, 20]) orders.delete('fixture-' + id);
  await signOut();
  await go('/login');
  await submitSignIn('staff@example.invalid');
  await until('location.pathname.startsWith("/store/")', 'Store staff workspace');
  await page.evaluate(`history.pushState({}, '', '/store/orders?order=17'); dispatchEvent(new PopStateEvent('popstate'))`);
  const values = `Array.from(document.querySelectorAll('section[aria-label="Customer Information"] dd'), field => field.textContent)`;
  await until(`${values}.length === 5`, 'staff order detail');
  assert.deepEqual(await page.evaluate(values), [contact.fullName, contact.phone, contact.email, contact.note, 'In-store collection']);
  await shot('staff-order-detail');
}

try {
  const pageUrl = await waitForDevToolsPage(profile);
  assert.ok(pageUrl, 'Chrome DevTools started');
  const ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data => respond(data).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Network.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 680, deviceScaleFactor: 1, mobile: false });

  await signInReturns();
  await shopping();
  await checkoutDuringUpdate();
  await unknownResult();
  await orderDetails();

  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write('PASS: sign-in returns, directory to order detail for shopper and Store, checkout during an update, one order after unknown results.\n');
  ws.close();
} finally {
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
