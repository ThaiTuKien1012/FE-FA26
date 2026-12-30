// Run with Vite serving locally: node --import tsx tests/customer-product-image.browser.mjs
// Uploaded product images have a RELATIVE public URL (/api/public/products/{id}/images/{file}). The storefront must render
// them unchanged and keep its fallback when the file is gone:
//   1. the customer home, the Store product list, the product page and the full cart page show the relative image (it loads);
//   2. a missing image (404) shows the "No image available" fallback instead of a broken picture, and an absolute external URL still works;
//   3. a product without an image shows the fallback.
// All API traffic is intercepted with fixtures, never a real backend, account or cart write.
// Any request outside the fixtures lands in `unexpected` and fails the test.
import assert from 'node:assert/strict';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { storefrontFixture, storefrontCartFixture, STOREFRONT_PRODUCT, STOREFRONT_PRODUCT_ID, STOREFRONT_SLUG, STOREFRONT_STORE, RELATED_PRODUCT_ID } from './storefront.fixtures.ts';
import { makePng } from './image-fixtures.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-product-image-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: 'ignore' });
const png = makePng(4, 4).toString('base64');
const sleep = ms => new Promise(done => setTimeout(done, ms));
class CDP {
  id = 0; pending = new Map(); handlers = new Map();
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', event => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const pending = this.pending.get(data.id); if (!pending) return;
        this.pending.delete(data.id);
        data.error ? pending.reject(new Error(data.error.message)) : pending.resolve(data.result);
      } else for (const handler of this.handlers.get(data.method) || []) void handler(data.params);
    });
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
      this.pending.set(id, { resolve: result => { clearTimeout(timer); resolve(result); }, reject: error => { clearTimeout(timer); reject(error); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, handler) { this.handlers.set(method, [...this.handlers.get(method) || [], handler]); }
  async evaluate(expression) {
    const result = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }
}
let page, closing = false;
const calls = [], unexpected = [], errors = [], checks = [];
const state = { role: 'END_CUSTOMER', storeId: null, imageMode: 'upload', cart: false };
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const where = () => page.evaluate('location.pathname + location.search');
const text = () => page.evaluate('document.body.innerText');
const has = label => until(`document.body.innerText.includes(${JSON.stringify(label)})`, label);
const hasNot = label => until(`!document.body.innerText.includes(${JSON.stringify(label)})`, 'absent: ' + label);
async function openHome(width = 1440) {
  await page.call('Emulation.setDeviceMetricsOverride', { width, height: width < 600 ? 844 : 1080, deviceScaleFactor: 1, mobile: width < 600 });
  await page.call('Page.navigate', { url: origin + '/customer-home' });
  await until('location.pathname === "/customer-home"', 'home URL');
}
const buttonByLabel = label => `[...document.querySelectorAll("button")].find(b=>(b.innerText.trim()===${JSON.stringify(label)}||b.getAttribute("aria-label")===${JSON.stringify(label)})&&!b.disabled)`;
async function clickText(label) {
  await until(`!!(${buttonByLabel(label)})`, 'button ' + label);
  assert.equal(await page.evaluate(`(()=>{const b=${buttonByLabel(label)};if(!b)return false;b.click();return true;})()`), true, 'Clickable button: ' + label);
}
async function setValue(id, value) {
  await page.evaluate('(()=>{const e=document.getElementById(' + JSON.stringify(id) + ');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' + JSON.stringify(value) + ');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
}
async function setSearch(value) {
  await page.evaluate('(()=>{const e=document.querySelector("input[aria-label=\\"Search products\\"]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' + JSON.stringify(value) + ');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
}
async function signInThroughForm(role) {
  state.role = role; state.storeId = role === 'MERCHANDISER' ? 1 : null;
  await until('!!document.querySelector("#identifier")', 'Sign-in form');
  await setValue('identifier', 'fixture@example.invalid'); await setValue('passcode', 'Fixture-password-2026!');
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
}
async function signOutLocally() {
  await page.evaluate('localStorage.clear();sessionStorage.clear()');
  await page.call('Network.clearBrowserCookies');
}
const json = (value, status = 200) => ({ status, body: value });
const managed = id => `/api/public/products/${id}/images/fixture.png`;
// Give every fixture product (and cart line) with a null image the chosen image state, as the Backend does after an upload.
function withImages(value) {
  if (Array.isArray(value)) return value.map(withImages);
  if (!value || typeof value !== 'object') return value;
  const copy = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withImages(item)]));
  if (typeof copy.productId === 'number' && 'imageUrl' in copy && copy.imageUrl === null) {
    if (state.imageMode === 'upload') copy.imageUrl = managed(copy.productId);
    else if (state.imageMode === 'missing') copy.imageUrl = `/api/public/products/${copy.productId}/images/gone.png`;
    else if (state.imageMode === 'external') copy.imageUrl = origin + '/images/catalogue-2026/oat-milk.png';
  }
  return copy;
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' })
  });
  calls.push({ path: url.pathname, method: request.method });
  if (/^\/api\/public\/products\/\d+\/images\/fixture\.png$/.test(url.pathname)) {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: png });
  }
  if (/^\/api\/public\/products\/\d+\/images\/gone\.png$/.test(url.pathname)) {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 404, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{"error":"Not found"}').toString('base64') });
  }
  let responseCode = 200, body, front;
  if (['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: state.storeId, status: 'ACTIVE', emailVerified: true };
  else if (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart` && request.method === 'GET') {
    body = withImages(state.cart ? storefrontCartFixture(STOREFRONT_STORE, 1, 1) : storefrontCartFixture(STOREFRONT_STORE));
  }
  else if (front = storefrontFixture(url.pathname, request.method, STOREFRONT_STORE)) { responseCode = front.status; body = withImages(front.body); }
  else { unexpected.push(request.method + ' ' + url.pathname + url.search); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
const decoded = selector => `(()=>{const images=[...document.querySelectorAll(${JSON.stringify(selector)})];return images.length>0&&images.every(i=>i.complete&&i.naturalWidth>0)})()`;
const srcs = selector => page.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(i=>i.getAttribute('src'))`);
const fallback = `#fm-products [role="img"][aria-label="No image for ${STOREFRONT_PRODUCT.name}"]`;
const shot = async name => {
  if (!process.env.PASPM_IMAGE_EVIDENCE) return;
  const data = await page.call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(process.env.PASPM_IMAGE_EVIDENCE, name + '.png'), Buffer.from(data.data, 'base64'));
};
async function open(path) {
  await page.call('Page.navigate', { url: origin + path });
  await until(`location.pathname + location.search === ${JSON.stringify(path)}`, 'page ' + path);
}
// The Store page address now opens that Store's home; its product list is below the fold and loads lazily.
async function openStore() {
  const home = `/customer-home?store=${STOREFRONT_SLUG}`;
  await page.call('Page.navigate', { url: origin + `/storefront?store=${STOREFRONT_SLUG}` });
  await until(`location.pathname + location.search === ${JSON.stringify(home)}`, 'the Store page address opens the Store home');
  await has(STOREFRONT_PRODUCT.name);
  await page.evaluate('document.querySelector("#fm-products .fm-product").scrollIntoView({block:"center"})');
}
try {
  const pageUrl = await waitForDevToolsPage(profile);
  assert.ok(pageUrl, 'Chrome DevTools started');
  const ws = new WebSocket(pageUrl);
  await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data => fixture(data).catch(error => { if (!closing && !/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Network.enable');
  await page.call('Network.setCacheDisabled', { cacheDisabled: true });
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // 1. A relative uploaded URL is rendered unchanged and loads, on every customer screen that shows a product picture.
  await open(`/customer-home?store=${STOREFRONT_SLUG}`);
  await until('!!document.querySelector(".fm-product")', 'home product card');
  await page.evaluate('document.querySelector(".fm-product").scrollIntoView({block:"center"})'); // lazy-loaded below the fold since the home redesign
  await until(decoded('.fm-product img'), 'home product image decoded');
  const homeSrcs = await srcs('.fm-product img'); // the product can appear in more than one home section (Fresh picks, Best picks)
  assert.ok(homeSrcs.length > 0 && homeSrcs.every(src => src === managed(STOREFRONT_PRODUCT_ID)), 'Home cards use the relative URL unchanged');
  await shot('storefront-home-product-image');
  checks.push('Customer home product card renders the relative upload URL');

  await openStore();
  await until(decoded('main img[alt="' + STOREFRONT_PRODUCT.name + '"]'), 'Store list image decoded');
  assert.ok((await srcs('main img[alt="' + STOREFRONT_PRODUCT.name + '"]')).every(src => src === managed(STOREFRONT_PRODUCT_ID)));
  await shot('storefront-list-product-image');
  checks.push('Store product list renders the relative upload URL');

  await open(`/product/${STOREFRONT_PRODUCT_ID}?store=${STOREFRONT_SLUG}`);
  await has(STOREFRONT_PRODUCT.name);
  await until(decoded('img[alt="' + STOREFRONT_PRODUCT.name + '"]'), 'detail image decoded');
  assert.ok((await srcs('img[alt="' + STOREFRONT_PRODUCT.name + '"]')).includes(managed(STOREFRONT_PRODUCT_ID)));
  await shot('storefront-detail-product-image');
  checks.push('Product page renders the relative upload URL');

  state.cart = true;
  await open(`/cart?store=${STOREFRONT_SLUG}`);
  await has('Sign in to view your cart'); await clickText('Sign in');
  await until('location.pathname === "/login"', 'cart asks a guest to sign in');
  await signInThroughForm('END_CUSTOMER');
  await until(`location.pathname + location.search === ${JSON.stringify(`/cart?store=${STOREFRONT_SLUG}`)}`, 'back on the cart');
  await has('Mật ong nguyên chất');
  // The closed quick cart holds the same picture and never loads it, so only the cart page's lines are read.
  const cartLineImage = '[aria-label="Items in your cart"] img[alt="Mật ong nguyên chất"]';
  await until(decoded(cartLineImage), 'cart line image decoded');
  assert.deepEqual(await srcs(cartLineImage), [managed(RELATED_PRODUCT_ID)], 'Cart line uses the relative URL unchanged');
  await shot('storefront-cart-line-image');
  checks.push('Full cart page renders the relative upload URL on the cart line');
  state.cart = false;

  // 2. A deleted/missing image falls back; an external absolute URL still works.
  state.imageMode = 'missing';
  await openStore();
  await until(`!!document.querySelector(${JSON.stringify(fallback)})`, 'fallback after a 404 image');
  assert.equal(await page.evaluate('document.querySelector("main img[alt=\\"' + STOREFRONT_PRODUCT.name + '\\"]")'), null, 'The broken picture is replaced, not left behind');
  await shot('storefront-list-image-404-fallback');
  checks.push('A 404 image shows the "No image for <product>" fallback');

  state.imageMode = 'external';
  await openStore();
  await until(decoded('main img[alt="' + STOREFRONT_PRODUCT.name + '"]'), 'external image decoded');
  assert.ok((await srcs('main img[alt="' + STOREFRONT_PRODUCT.name + '"]')).every(src => src.startsWith(origin + '/images/')));
  checks.push('An absolute external image URL still renders');

  // 3. No image at all.
  state.imageMode = 'none';
  await openStore();
  await until(`!!document.querySelector(${JSON.stringify(fallback)})`, 'fallback without an image');
  checks.push('A product without an image shows the fallback');

  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0 }, null, 2));
} catch (error) {
  const context = page ? await page.evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(-900)})').catch(() => null) : null;
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, context, recentCalls: calls.slice(-12) }, null, 2));
  process.exitCode = 1;
} finally {
  closing = true;
  if (page) { try { await page.call('Browser.close'); } catch {} page.ws.close(); }
  if (chrome.exitCode === null) await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-customer-product-image-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
