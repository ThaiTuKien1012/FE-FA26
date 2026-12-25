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

const stores = ['demo-a', 'demo-b'].map((storeSlug, index) => ({ storeSlug, name: `Demo Store ${index ? 'B' : 'A'}`, iconUrl: null, bannerUrl: null }));
const products = [
  { productId: 11, name: 'Bread from A', description: null, imageUrl: null, unit: 'loaf', sellingPrice: 42000, category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' },
  { productId: 22, name: 'Milk from B', description: null, imageUrl: null, unit: 'item', sellingPrice: 21000, category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' },
];
const unexpected = [];
let page;
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  const details = await page.evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(0,1800),dialog:document.querySelector("dialog[open]")?.innerText})');
  throw new Error('UI timeout: ' + label + ' ' + JSON.stringify({ details, unexpected }));
}
async function respond({ requestId, request }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  if (request.method === 'POST' && url.pathname === '/api/storefront/demo-a/checkout/quotes') {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 502, body: '' });
  }
  let body;
  if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/refresh') {
    body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  } else if (url.pathname === '/api/auth/me') {
    body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  } else if (url.pathname === '/api/storefront/stores') body = stores;
  else {
    const match = /^\/api\/storefront\/(demo-a|demo-b)\/(home|products|cart)$/.exec(url.pathname);
    if (match) {
      const index = match[1] === 'demo-a' ? 0 : 1;
      const store = stores[index];
      const product = products[index];
      if (match[2] === 'home') body = { store, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [], catalog: [{ categoryId: 1, name: 'Food', products: [product] }], highlights: [] };
      else if (match[2] === 'products') body = { items: [product], page: 0, pageSize: 20, totalElements: 1 };
      else body = { cartId: index + 1, store, version: 1, currency: 'VND', updatedAt: null,
        items: [{ itemId: index + 1, productId: product.productId, name: product.name, imageUrl: null, unit: product.unit,
          quantity: index ? 1 : 2, unitPrice: product.sellingPrice, lineTotal: product.sellingPrice * (index ? 1 : 2), state: 'AVAILABLE' }],
        subtotal: product.sellingPrice * (index ? 1 : 2) };
    }
  }
  if (body === undefined) { unexpected.push(`${request.method} ${url.pathname}`); body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode: unexpected.at(-1) === `${request.method} ${url.pathname}` ? 500 : 200,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

try {
  const pageUrl = await waitForDevToolsPage(profile);
  assert.ok(pageUrl, 'Chrome DevTools started');
  const ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  const errors = [];
  page.on('Fetch.requestPaused', data => respond(data).catch(error => errors.push(error.message)));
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
  await until('!!document.querySelector("select[aria-label=\\"Choose store\\"]")', 'store selector');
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
  await page.evaluate('document.querySelector(".customer-carts-store button").click()');
  await until('location.pathname + location.search === "/cart?store=demo-a" && document.querySelector(".customer-cart-items")?.innerText.includes("Bread from A")', 'Store A cart editor');
  assert.equal(await page.evaluate('document.querySelector(".customer-cart-items").innerText.includes("Milk from B")'), false);
  const checkout = 'document.querySelector(".customer-checkout-open")';
  await until(`${checkout} && !${checkout}.disabled`, 'Checkout is available');
  const buttonHeight = await page.evaluate(`${checkout}.getBoundingClientRect().height`);
  await page.evaluate(`${checkout}.click()`);
  const dismiss = `document.querySelector('[aria-label="Dismiss checkout notification"]')`;
  await until(`${dismiss}?.parentElement.querySelector('[role="alert"]')?.textContent.includes('temporarily unavailable')`, 'checkout error toast');
  assert.equal(await page.evaluate(`${checkout}.getBoundingClientRect().height`), buttonHeight);
  await page.evaluate(`${dismiss}.click()`);
  await until(`!${dismiss}`, 'checkout toast dismissed');
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write('PASS: Store B quick cart and /cart show both stores; editing opens the selected store cart; a failed checkout quote shows a dismissible toast.\n');
  ws.close();
} finally {
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
