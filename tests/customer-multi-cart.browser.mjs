// Run with Vite on port 3000 and CUSTOMER_TEST_CHROME set to Chrome's executable.
// Browser fixture: two stores have separate server carts, both visible in the quick cart and /cart.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-multi-cart-'));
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

const stores = ['demo-a', 'demo-b'].map((storeSlug, index) => ({ storeSlug, name: `Demo Store ${index ? 'B' : 'A'}`, iconUrl: index ? null : '/fixture/logo.svg', bannerUrl: index ? null : '/fixture/banner.svg' }));
const products = [
  { productId: 11, name: 'Bread from A', description: null, imageUrl: null, unit: 'loaf', sellingPrice: 42000, category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' },
  { productId: 22, name: 'Milk from B', description: null, imageUrl: null, unit: 'item', sellingPrice: 21000, category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' },
];
const unexpected = [];
const checkoutPath = '/api/storefront/demo-a/checkout';
let expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
const contact = { fullName: 'Pickup Fixture', phone: '+84 900-000.000', email: 'pickup@example.test', note: '<b>plain</b>' };
let cartVersion = 1, quoteReads = 0;
const failures = [[400, { fieldErrors: { email: 'Check email.' } }], [409, { code: 'CHECKOUT_QUOTE_STALE' }]];
const orderWrites = [], attemptWrites = [];
let brokenQr = false;
let cartUnavailable = false;
let failQuote = true, transferEnabled = true, orderMethod = 'PAY_AT_PICKUP', attempt = false;
let paymentStatus = 'UNPAID', paymentUnavailable = false;
const checkoutLine = { productId: 11, name: 'Bread from A', quantity: 2, unitPrice: 42000, discountAmount: 0, lineTotal: 84000 };
const fulfillment = () => paymentStatus === 'PAID' ? 'CONFIRMED' : 'PENDING_PAYMENT';
const orderView = () => ({
  orderId: 17, version: 1, paymentMethod: orderMethod, fulfillmentStatus: fulfillment(), paymentStatus,
  expiresAt, createdAt: new Date().toISOString(), currency: 'VND', totalAmount: 84000,
  subtotal: 84000, savings: 0, paidAmount: paymentStatus === 'PAID' ? 84000 : 0, items: [checkoutLine],
});
const paymentView = () => ({
  orderId: 17, paymentMethod: orderMethod, paymentStatus, fulfillmentStatus: fulfillment(),
  attemptStatus: attempt ? (paymentStatus === 'PAID' ? 'PAID' : paymentStatus === 'REVIEW_REQUIRED' ? 'MANUAL_REVIEW' : 'PENDING') : null,
  qrUrl: attempt && paymentStatus === 'UNPAID' ? 'https://qr.sepay.vn/img?fixture' : null,
  bankCode: 'TEST', accountNumber: '000123', accountName: 'Fixture Store', amount: 84000,
  transferDescription: 'TEST-SEPAY-17', transferReference: 'TEST-SEPAY-17', createdAt: null, expiresAt,
});
let page;
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  const details = await page.evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(0,1800),dialog:document.querySelector("dialog[open]")?.innerText})');
  throw new Error('UI timeout: ' + label + ' ' + JSON.stringify({ details, unexpected }));
}
async function respond({ requestId, request }) {
  const url = new URL(request.url);
  const qr = url.href === 'https://qr.sepay.vn/img?fixture';
  if (qr && brokenQr) return page.call('Fetch.fulfillRequest', { requestId, responseCode: 404 });
  if (qr || ['/fixture/logo.svg', '/fixture/banner.svg'].includes(url.pathname)) return page.call('Fetch.fulfillRequest', {
    requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }, { name: 'Access-Control-Allow-Origin', value: '*' }],
    body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><rect width="180" height="180" fill="black"/></svg>').toString('base64'),
  });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  if (failQuote && request.method === 'POST' && url.pathname === checkoutPath + '/quotes') {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 502, body: '' });
  }
  let body;
  if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 };
  else if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/refresh') {
    body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  } else if (url.pathname === '/api/auth/me') {
    body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  } else if (url.pathname === '/api/storefront/stores') body = stores;
  else if (request.method === 'GET' && /^\/api\/storefront\/demo-[ab]\/(category-shelves|(cart|products\/\d+)\/(category-shelf|related-products))$/.test(url.pathname)) body = [];
  else if (url.pathname === checkoutPath + '/payment-methods') body = transferEnabled ? ['PAY_AT_PICKUP', 'SEPAY_TRANSFER'] : ['PAY_AT_PICKUP'];
  else if (url.pathname === checkoutPath + '/quotes') body = { quoteId: 5 + ++quoteReads, cartVersion, expiresAt: new Date(Date.now() + 300_000).toISOString(),
    currency: 'VND', items: [checkoutLine], subtotal: 84000, savings: 0, totalAmount: 84000 };
  else if (url.pathname === checkoutPath + '/orders' && request.method === 'POST') {
    const header = Object.entries(request.headers).find(([name]) => name.toLowerCase() === 'idempotency-key')?.[1];
    if (failures.length) {
      const [responseCode, error] = failures.shift();
      return page.call('Fetch.fulfillRequest', { requestId, responseCode, body: Buffer.from(JSON.stringify(error)).toString('base64') });
    }
    orderWrites.push({ key: header, payload: JSON.parse(request.postData) });
    orderMethod = orderWrites.at(-1).payload.paymentMethod;
    if (orderMethod === 'SEPAY_TRANSFER' && orderWrites.filter(write => write.payload.paymentMethod === orderMethod).length === 1) {
      return page.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' });
    }
    body = orderView();
  } else if (url.pathname === checkoutPath + '/orders/17') body = { ...orderView(), contact: { ...contact, phone: '0900000000' } };
  else if (url.pathname === checkoutPath + '/orders/17/payment') {
    if (paymentUnavailable) return page.call('Fetch.fulfillRequest', {
      requestId, responseCode: 503, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify({ code: 'SEPAY_DISABLED' })).toString('base64'),
    });
    body = paymentView();
  }
  else if (url.pathname === checkoutPath + '/orders/17/payment-attempts' && request.method === 'POST') {
    attemptWrites.push(request.postData ?? null);
    attempt = true;
    body = paymentView();
  } else {
    const match = /^\/api\/storefront\/(demo-a|demo-b)\/(home|products|cart)$/.exec(url.pathname);
    if (match) {
      const index = match[1] === 'demo-a' ? 0 : 1;
      const store = stores[index];
      const product = products[index];
      if (match[2] === 'home') body = { store, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [], catalog: [{ categoryId: 1, name: 'Food', products: [product] }], highlights: [] };
      else if (match[2] === 'products') body = { items: [product], page: 0, pageSize: 20, totalElements: 1 };
      else body = { cartId: index + 1, store, version: cartVersion, currency: 'VND', updatedAt: null,
        items: [{ itemId: index + 1, productId: product.productId, name: product.name, imageUrl: null, unit: product.unit,
          quantity: index ? 1 : 2, unitPrice: product.sellingPrice, lineTotal: product.sellingPrice * (index ? 1 : 2), state: !index && cartUnavailable ? 'OUT_OF_STOCK' : 'AVAILABLE' }],
        subtotal: product.sellingPrice * (index ? 1 : 2) };
    }
  }
  if (body === undefined) { unexpected.push(`${request.method} ${url.pathname}`); body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode: unexpected.at(-1) === `${request.method} ${url.pathname}` ? 500 : 200,
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json' },
      ...(['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)
        ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : []),
    ], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

try {
  const pageUrl = await waitForDevToolsPage(profile);
  assert.ok(pageUrl, 'Chrome DevTools started');
  const ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  const errors = [];
  // A navigation drops the delayed requests of the page it leaves; answering those fails and does not matter.
  page.on('Fetch.requestPaused', data => respond(data).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Network.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await page.call('Page.navigate', { url: origin + '/login' });
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await page.evaluate(`(()=>{for(const [id,value] of [['identifier','fixture@example.invalid'],['passcode','Fixture-password-2026!']]){
    const input=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('#identifier').closest('form').requestSubmit();})()`);
  await until('location.pathname === "/customer-home"', 'customer home after sign-in');
  await until('!!document.querySelector(".customer-header-account button:not(.customer-sign-in)")', 'signed-in header');
  await until('!!document.querySelector(".customer-directory-card[href=\\"/customer-home?store=demo-a\\"]")', 'the Store directory after sign-in');
  await page.evaluate('document.querySelector(".customer-directory-card[href=\\"/customer-home?store=demo-a\\"]").click()');
  await until('location.pathname + location.search === "/customer-home?store=demo-a" && !!document.querySelector("select[aria-label=\\"Choose store\\"]")', 'store selector');
  await page.evaluate(`(()=>{const select=document.querySelector('select[aria-label="Choose store"]');select.value='demo-b';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until('document.querySelector("#home-title")?.textContent === "Demo Store B"', 'Store B selected');
  await page.evaluate('document.querySelector(".fm-cart-trigger").click()');
  await until('document.querySelector("dialog[open] .customer-carts-overview")?.innerText.includes("Bread from A")', 'cross-store quick cart');
  assert.equal(await page.evaluate('document.querySelector("dialog[open]").innerText.includes("Milk from B")'), true);
  assert.equal(await page.evaluate('document.querySelector("dialog[open] .fm-cart-dialog-header p")?.textContent.includes("3 items · 2 stores")'), true);
  assert.equal(await page.evaluate('document.querySelector("dialog[open] .customer-carts-overview-total")?.innerText.includes("105.000")'), true);
  assert.equal(await page.evaluate('document.querySelector("dialog[open]").innerText.includes("View all carts")'), false);
  if (process.env.PASPM_CART_EVIDENCE) {
    const screenshot = await page.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(process.env.PASPM_CART_EVIDENCE, Buffer.from(screenshot.data, 'base64'));
  }
  assert.equal(await page.evaluate('document.querySelectorAll("dialog[open] .customer-carts-store-footer button").length'), 2);
  await page.evaluate('document.querySelector("dialog[open] .customer-carts-store-footer button").click()');
  await until('location.pathname + location.search === "/cart?store=demo-a" && document.querySelector(".customer-cart-items")?.innerText.includes("Bread from A")', 'Store A cart editor');
  await page.evaluate('history.back()');
  await until('location.pathname === "/customer-home"', 'return to shopping');
  await page.evaluate('history.pushState({}, "", "/cart"); window.dispatchEvent(new PopStateEvent("popstate"))');
  await until('location.pathname === "/cart" && document.querySelector(".customer-carts-overview")?.innerText.includes("Bread from A")', 'all carts page');
  assert.equal(await page.evaluate('document.querySelector(".customer-carts-overview").innerText.includes("Milk from B")'), true);
  await until(`document.querySelector('.customer-carts-overview:not(.is-compact) img[src="/fixture/logo.svg"]')?.naturalWidth === 180`, 'signed-in carts display the Store logo');
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.customer-carts-overview:not(.is-compact) .customer-carts-store')].map(store =>
    [...store.querySelectorAll('img[src^="/fixture/"]')].map(img => img.alt).sort())`),
    [['Logo for Demo Store A'], []], 'only the logo, on the correct Store');
  await page.evaluate('document.querySelector(".customer-carts-store button").click()');
  await until('location.pathname + location.search === "/cart?store=demo-a" && document.querySelector(".customer-cart-items")?.innerText.includes("Bread from A")', 'Store A cart editor');
  assert.equal(await page.evaluate('document.querySelector(".customer-cart-items").innerText.includes("Milk from B")'), false);
  const checkout = 'document.querySelector(".customer-checkout-open")';
  await until(`${checkout} && !${checkout}.disabled`, 'Checkout is available');
  await until("document.querySelector('.customer-cart-payment-preview')?.innerText.includes('Bank transfer via SePay')", 'payment options appear before checkout');
  assert.equal(await page.evaluate(`(() => {
    const bar = document.querySelector('.customer-cart-checkout-bar');
    return getComputedStyle(bar).position === 'fixed' && Math.abs(bar.getBoundingClientRect().bottom - innerHeight) <= 1
      && bar.querySelector('.customer-cart-mobile-total').innerText.includes('84.000');
  })()`), true, 'mobile checkout keeps the server cart total at the bottom');
  const refreshCart = 'document.querySelector(".customer-cart-items-heading button")';
  cartUnavailable = true;
  await page.evaluate(`${refreshCart}.click()`);
  await until(`${checkout}.disabled && document.querySelector('#customer-cart-checkout-blocker')?.textContent.includes('Bread from A')`, 'unavailable item is identified next to disabled checkout');
  cartUnavailable = false;
  await page.evaluate(`${refreshCart}.click()`);
  await until(`!${checkout}.disabled && !document.querySelector('#customer-cart-checkout-blocker')`, 'checkout becomes available with a valid cart');

  const buttonHeight = await page.evaluate(`${checkout}.getBoundingClientRect().height`);
  await page.evaluate(`${checkout}.click()`);
  const dismiss = `document.querySelector('[aria-label="Dismiss checkout notification"]')`;
  await until(`${dismiss}?.parentElement.querySelector('[role="alert"]')?.textContent.includes('temporarily unavailable')`, 'checkout error toast');
  assert.equal(await page.evaluate(`${checkout}.getBoundingClientRect().height`), buttonHeight);
  await page.evaluate(`${dismiss}.click()`);
  await until(`!${dismiss}`, 'checkout toast dismissed');
  failQuote = false;
  transferEnabled = false;
  await page.evaluate(`${refreshCart}.click()`);
  await until("document.querySelector('.customer-cart-payment-preview')?.innerText.includes('Pay at pickup') && !document.querySelector('.customer-cart-payment-preview')?.innerText.includes('SePay')", 'a pickup-only store does not advertise SePay');
  const confirm = 'document.querySelector(".customer-checkout-confirm")';
  await page.evaluate(`${checkout}.click()`);
  await until(`document.querySelector("dialog[open] .customer-checkout-body") && !${confirm}.disabled`, 'pickup-only checkout');
  assert.equal(await page.evaluate('!!document.querySelector(".customer-checkout-methods")'), false);
  const values = 'Object.fromEntries([...document.querySelectorAll(".checkout-contact input,.checkout-contact textarea")].map(e => [e.name,e.value]))';
  assert.deepEqual(await page.evaluate(values), { fullName: 'Customer Fixture', phone: '', email: 'fixture@example.invalid', note: '' });
  const fill = () => page.evaluate(`Object.entries(${JSON.stringify(contact)}).forEach(([name,value]) => {
    const field = document.querySelector('.checkout-contact [name="'+name+'"]');
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,value);
    field.dispatchEvent(new Event('input',{bubbles:true}));
  })`);
  await page.evaluate(`${confirm}.click()`);
  await until('document.activeElement.name === "phone" && document.activeElement.matches("[aria-invalid=true]")', 'first invalid input');
  await fill();
  await page.evaluate(`document.querySelector("[aria-label='Close order review']").click()`);
  await page.evaluate(`${checkout}.click()`);
  assert.deepEqual(await page.evaluate(values), contact);
  await page.evaluate(`window.realNow = Date.now; Date.now = () => window.realNow() + 301000; ${confirm}.click(); Date.now = window.realNow;`);
  await until(`${confirm}.innerText.includes('Refresh price')`, 'expired quote needs refresh');
  await page.evaluate(`${confirm}.click()`);
  await until(`${confirm}.innerText.includes('Place order') && !${confirm}.disabled`, 'price renewed after five minutes');
  assert.deepEqual(await page.evaluate(values), contact);
  await page.evaluate(`document.querySelector("[aria-label='Close order review']").click()`);
  cartVersion++;
  const previousReads = quoteReads;
  await page.evaluate(`${refreshCart}.click()`);
  await until(`!${refreshCart}.disabled && !${checkout}.disabled`, 'changed cart ready');
  await page.evaluate(`${checkout}.click()`);
  await until(`document.querySelector("dialog[open]") && !${confirm}.disabled`, 'changed cart quote ready');
  assert.equal(quoteReads, previousReads + 1);
  assert.deepEqual(await page.evaluate(values), contact);
  await page.evaluate(`${confirm}.click()`);
  await until('document.activeElement.name === "email" && document.querySelector(".checkout-contact").innerText.includes("Check email.")', 'server field error');
  await page.evaluate(`${confirm}.click()`);
  await until('document.querySelector("dialog").innerText.includes("previous quote changed")', 'quote renewed');
  assert.deepEqual(await page.evaluate(values), contact);
  await page.evaluate(`${confirm}.click()`);
  await until("location.search.includes('order=17') && document.body.innerText.includes('Pay at pickup')", 'pickup order opened');
  assert.deepEqual(orderWrites[0].payload.contact, contact);
  await until('document.body.innerText.includes("<b>plain</b>") && document.body.innerText.includes("0900000000")', 'detail renders pickup snapshot as text');
  assert.equal(attemptWrites.length, 0);
  assert.equal(orderWrites[0].payload.paymentMethod, 'PAY_AT_PICKUP');

  transferEnabled = true;
  await page.call('Page.navigate', { url: origin + '/cart?store=demo-a' });
  await until(`${checkout} && !${checkout}.disabled`, 'cart available for a second order');
  await page.evaluate(`${checkout}.click()`);
  await until('document.querySelector(".customer-checkout-methods")?.innerText.includes("Bank transfer via SePay")', 'SePay offered by the selected store');
  assert.equal(await page.evaluate('document.querySelector(".customer-checkout-methods input").checked'), true);
  await page.evaluate('document.querySelectorAll(".customer-checkout-methods input")[1].click()');
  await fill();
  await page.evaluate(`${confirm}.click(); ${confirm}.click()`);
  await until('document.querySelector("dialog[open]")?.innerText.includes("The order result is unknown")', 'transport failure preserves the transfer confirmation');
  assert.equal(await page.evaluate('document.querySelectorAll(".checkout-contact :disabled").length'), 4);
  assert.deepEqual(orderWrites[1].payload.contact, contact);
  assert.equal(orderWrites.length, 2);
  assert.equal(await page.evaluate('document.querySelectorAll(".customer-checkout-methods input:disabled").length'), 2);
  await page.evaluate(`${confirm}.click()`);
  await until('document.querySelector(".customer-transfer-instructions img")?.naturalWidth === 180', 'order displays backend QR');
  // The reference equals the transfer content here, so it is shown once; the QR can be saved as a file.
  assert.equal(await page.evaluate('document.querySelector(".customer-transfer").innerText.split("TEST-SEPAY-17").length - 1'), 1);
  assert.equal(await page.evaluate('document.querySelector(".customer-transfer").innerText.includes("Transfer reference")'), false);
  await page.evaluate('HTMLAnchorElement.prototype.click = function () { window.savedQr = [this.download, this.href.slice(0, 5)]; }');
  await page.evaluate('[...document.querySelectorAll(".customer-transfer button")].find(button => button.innerText.trim() === "Download QR").click()');
  await until('document.querySelector(".customer-transfer")?.innerText.includes("QR picture downloaded.")', 'QR picture is saved');
  assert.deepEqual(await page.evaluate('window.savedQr'), ['order-17-qr.png', 'blob:']);
  assert.deepEqual(orderWrites[1], orderWrites[2]);
  assert.ok(orderWrites[1].key);
  assert.deepEqual(attemptWrites, [null]);
  brokenQr = true;
  await page.evaluate('window.beforeSePayReload = true');
  await page.call('Page.reload');
  await until('!window.beforeSePayReload && document.querySelector(".customer-transfer-instructions")?.innerText.includes("TEST-SEPAY-17")', 'reload restores transfer instructions');
  assert.equal(attemptWrites.length, 1);
  await until(`document.querySelector('.customer-transfer-instructions')?.innerText.includes('Transfer manually using the details below.')`, 'broken QR has manual instructions');
  const manual = await page.evaluate('document.querySelector(".customer-transfer-instructions").innerText');
  for (const detail of ['84.000', 'TEST-SEPAY-17', 'TEST', '000123', 'Fixture Store']) assert.ok(manual.includes(detail), detail);
  assert.equal(await page.evaluate('document.querySelector(".customer-transfer-bank dd").textContent'), 'TEST');
  assert.equal(manual.includes('Download QR'), false);
  assert.equal(await page.evaluate('document.querySelectorAll(".customer-transfer-instructions img").length'), 0);
  brokenQr = false;
  paymentUnavailable = true;
  await until("(() => { const button = document.querySelector('.customer-transfer button'); if (!button || button.disabled) return false; button.click(); return true; })()", 'refresh transfer status');
  await until('document.querySelector(".customer-transfer [role=alert]")?.innerText.includes("unavailable")', 'SePay disabled hides payment instructions');
  assert.equal(await page.evaluate('!!document.querySelector(".customer-transfer-instructions")'), false);
  paymentUnavailable = false;
  await until("(() => { const button = document.querySelector('.customer-transfer button'); if (!button || button.disabled) return false; button.click(); return true; })()", 'refresh transfer status');
  await until('!!document.querySelector(".customer-transfer-instructions")', 'user can recheck after service recovery');
  paymentStatus = 'REVIEW_REQUIRED';
  await until('document.querySelector(".customer-transfer")?.innerText.includes("needs review")', 'poll observes payment review');
  assert.equal(await page.evaluate('!!document.querySelector(".customer-transfer-instructions")'), false);
  paymentStatus = 'PAID';
  await page.call('Page.reload');
  await until('document.querySelector(".customer-transfer")?.innerText.includes("Payment confirmed.") && document.body.innerText.includes("Confirmed")', 'paid only after server confirmation');
  assert.equal(attemptWrites.length, 1);
  paymentStatus = 'UNPAID';
  expiresAt = new Date(Date.now() - 1000).toISOString();
  await page.call('Page.reload');
  await until('document.querySelector(".customer-transfer")?.innerText.includes("deadline has passed")', 'expired instructions stay hidden');
  assert.equal(await page.evaluate('!!document.querySelector(".customer-transfer-instructions")'), false);
  assert.equal(attemptWrites.length, 1);

  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write('PASS: Store B quick cart and /cart show both stores; editing opens the selected store cart; checkout covers pickup, SePay retry and restore, QR, review, and paid confirmation.\n');
  ws.close();
} finally {
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
