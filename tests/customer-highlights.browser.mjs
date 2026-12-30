// Run with Vite serving locally: node --import tsx tests/customer-highlights.browser.mjs
// Cold-start highlights (F09 `highlights`, PUSH_PRIORITY / SEASONAL / NEW_ARRIVALS), driven in a real (headless) browser:
//   1. the customer home (also reached by the old Store address) shows the three sections after the catalogue, a product only in the first section
//      it belongs to, with no discount labels, and nothing when the field is missing;
//   2. a highlight card on the Store home adds to the Store cart through the versioned (If-Match) flow: a stale version (409
//      CART_VERSION_CONFLICT) reloads the cart with a GET, the POST is not replayed, the message is shown, and the second add
//      sends the strong version of the reloaded cart.
// All API traffic is intercepted with fixtures, never a real backend, account or cart write.
// Any request outside the fixtures lands in `unexpected` and fails the test.
import assert from 'node:assert/strict';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { storefrontFixture, STOREFRONT_PRODUCT, STOREFRONT_PRODUCT_ID, STOREFRONT_SLUG, STOREFRONT_STORE,
  RELATED_PRODUCT_ID, UNAVAILABLE_RELATED_PRODUCT_ID, CROSS_SELL_PRODUCT_ID, storefrontCartFixture, STOREFRONT_WITH_IMAGES, STOREFRONT_WITH_BROKEN_IMAGES } from './storefront.fixtures.ts';
import { policy } from './f06.fixtures.ts';
import { conversionRequestFixture, conversionRunFixture } from './f05.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-highlights-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-cart-preview-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: 'ignore' });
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
const state = { role: 'END_CUSTOMER', storeId: null, storefront: STOREFRONT_STORE, bundle: false, placements: false, highlights: false, cartVersion: 0, cartQuantity: 0 };
let cartVersion = 0;
let cartItems = [];
const cartWrites = [];
const pixelPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)})`, text);
const where = () => page.evaluate('location.pathname + location.search');
async function openAsGuest(path) {
  // A fresh navigation with no session: clear any stored session first.
  await page.call('Page.navigate', { url: origin + path });
  await until(`location.pathname + location.search === ${JSON.stringify(path)} || location.pathname === "/login"`, 'page ' + path);
}
// A button is found by its visible text or, for icon buttons, by its accessible label.
const buttonByLabel = label => `[...document.querySelectorAll("button")].find(b=>(b.innerText.trim()===${JSON.stringify(label)}||b.getAttribute("aria-label")===${JSON.stringify(label)})&&!b.disabled)`;
async function clickText(label) {
  await until(`!!(${buttonByLabel(label)})`, 'button ' + label);
  assert.equal(await page.evaluate(`(()=>{const b=${buttonByLabel(label)};if(!b)return false;b.click();return true;})()`), true, 'Clickable button: ' + label);
}
async function setValue(id, value) {
  await page.evaluate('(()=>{const e=document.getElementById(' + JSON.stringify(id) + ');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' + JSON.stringify(value) + ');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
}
async function signInThroughForm(role) {
  state.role = role; state.storeId = role === 'MERCHANDISER' ? 1 : null;
  await until('!!document.querySelector("#identifier")', 'Sign-in form');
  await setValue('identifier', 'fixture@example.invalid'); await setValue('passcode', 'Fixture-password-2026!');
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
}
// A guest has no session, so a stale one from an earlier scenario must be gone before the next scenario.
async function signOutLocally() {
  await page.evaluate('localStorage.clear();sessionStorage.clear()');
  await page.call('Network.clearBrowserCookies');
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' })
  });
  const write = request.method === 'POST' && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart/items`;
  const ifMatch = write ? Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'if-match')?.[1] : undefined;
  const sent = write ? JSON.parse(request.postData || 'null') : undefined;
  calls.push({ path: url.pathname, method: request.method, ifMatch, sent });
  if (!(state.placements || state.highlights) && (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart` || url.pathname.startsWith(`/api/storefront/${STOREFRONT_SLUG}/cart/items`) || url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart/bundles`)) {
    let code = 200;
    const bundle = url.pathname.endsWith('/bundles');
    if (request.method !== 'GET') {
      const version = Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'if-match')?.[1];
      assert.equal(version, `"${cartVersion}"`, 'Every cart write sends the last confirmed version');
      cartWrites.push({ method: request.method, path: url.pathname, body: request.postData });
      const payload = JSON.parse(request.postData || '{}');
      if (bundle) assert.deepEqual(payload, { bundleKey: 'fixture-opaque-bundle' }, 'Add-bundle accepts only the opaque home key');
      const quantity = bundle ? 1 : payload.quantity;
      if (request.method === 'POST') cartItems = [{ itemId: 71, productId: STOREFRONT_PRODUCT_ID, name: STOREFRONT_PRODUCT.name, imageUrl: null, unit: STOREFRONT_PRODUCT.unit, quantity, unitPrice: 21000.5, lineTotal: 21000.5 * quantity, state: 'AVAILABLE', addedFromBundle: bundle }];
      else if (request.method === 'PATCH') cartItems = cartItems.map(item => ({ ...item, quantity: payload.quantity, lineTotal: item.unitPrice * payload.quantity }));
      else if (request.method === 'DELETE') cartItems = [];
      cartVersion++;
    }
    const cart = { cartId: cartVersion ? 31 : null, store: state.storefront, version: cartVersion, currency: 'VND', updatedAt: null, items: cartItems, subtotal: cartItems.reduce((sum, item) => sum + item.lineTotal, 0) };
    const body = bundle ? { cart, components: [{ productId: STOREFRONT_PRODUCT_ID, requested: 1, added: 1 }, { productId: 502, requested: 1, added: 0 }] } : cart;
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
  }
  if ([STOREFRONT_WITH_IMAGES.iconUrl, STOREFRONT_WITH_IMAGES.bannerUrl].includes(url.pathname)) {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: pixelPng });
  }
  let responseCode = 200, body, front;
  if (['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: state.storeId, status: 'ACTIVE', emailVerified: true };
  else if (url.pathname === '/api/auth/logout' || url.pathname === '/api/auth/logout-all') body = { message: 'Logged out' };
  else if ([STOREFRONT_WITH_BROKEN_IMAGES.iconUrl, STOREFRONT_WITH_BROKEN_IMAGES.bannerUrl].includes(url.pathname)) {
    responseCode = 404; body = { error: 'Missing image fixture' };
  }
  else if (write && (state.placements || state.highlights) && sent?.productId === RELATED_PRODUCT_ID && sent?.quantity === 1 && ifMatch === `"${state.cartVersion}"`) {
    if (state.cartVersion === 0) {
      state.cartVersion++;
      responseCode = 409;
      body = { code: 'CART_VERSION_CONFLICT', error: 'Fixture cart changed' };
    } else {
      state.cartVersion++;
      state.cartQuantity++;
      body = storefrontCartFixture(state.storefront, state.cartVersion, state.cartQuantity);
    }
  }
  else if (front = storefrontFixture(url.pathname, request.method, state.storefront, state.placements ? origin : undefined, state.highlights ? origin : undefined)) {
    responseCode = front.status;
    body = (state.placements || state.highlights) && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart`
      ? storefrontCartFixture(state.storefront, state.cartVersion, state.cartQuantity) : front.body;
    if (state.bundle && url.pathname.endsWith('/home')) body = { ...body, fallbackType: null, campaignName: 'Fixture campaign', zones: [{ name: 'BUNDLE', placements: [{ type: 'BUNDLE', blockNo: 1, startPosition: 0, bundleKey: 'fixture-opaque-bundle', products: [STOREFRONT_PRODUCT, { ...STOREFRONT_PRODUCT, productId: 502, name: 'Fixture bread', availability: 'OUT_OF_STOCK' }] }] }] };
  }
  else if (url.pathname === '/api/recommendations/config') body = policy;
  // The F06 run screen reads the analysis list and detail, the selected run, its recommendations and the expiry alerts (all empty pages).
  else if (url.pathname === '/api/mining/requests') body = { items: [{ ...conversionRequestFixture('WHOLE_UNIT_HALF_UP', 'FAILED', state.storeId), comparisonStatus: 'FAILED', requestId: 17 }], page: 0, pageSize: 20, totalElements: 1 };
  else if (url.pathname === '/api/mining/requests/17') body = { ...conversionRequestFixture('WHOLE_UNIT_HALF_UP', 'FAILED', state.storeId), comparisonStatus: 'FAILED', requestId: 17 };
  else if (/^\/api\/mining\/runs\/\d+$/.test(url.pathname)) body = { ...conversionRunFixture('WHOLE_UNIT_HALF_UP', 'COMPLETED', state.storeId), runId: Number(url.pathname.split('/').at(-1)), requestId: 17 };
  else if (url.pathname === '/api/recommendations') body = { items: [], page: Number(url.searchParams.get('page') || 0), pageSize: Number(url.searchParams.get('pageSize') || 20), totalElements: 0, ordering: 'RANKED_WITHIN_SOURCE_RUN' };
  else if (url.pathname === '/api/recommendations/expiry-push') body = { items: [], page: 0, pageSize: Number(url.searchParams.get('pageSize') || 20), totalElements: 0, asOfDate: '2026-11-26', timeZone: 'Asia/Ho_Chi_Minh', checkedAt: '2026-11-25T17:00:00Z', warnings: [] };
  else { unexpected.push(request.method + ' ' + url.pathname + url.search); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
const cartCalls = () => calls.filter(call => call.path.startsWith(`/api/storefront/${STOREFRONT_SLUG}/cart`));
const writes = () => cartCalls().filter(call => call.method === 'POST');
const sections = '#fm-highlights, #shop-highlights';
const names = (root, key) => `[...document.querySelectorAll('${root} [data-highlight="${key}"] h3 button')].map(a => a.textContent)`;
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
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
  const shot = async name => {
    if (!process.env.PASPM_PLACEMENT_EVIDENCE) return;
    const screenshot = await page.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(process.env.PASPM_PLACEMENT_EVIDENCE, name + '.png'), Buffer.from(screenshot.data, 'base64'));
  };
  const titles = ['Priority to sell today', 'In season', 'New arrivals'];

  // 1a. The Store home.
  state.highlights = true;
  await openAsGuest(`/customer-home?store=${STOREFRONT_SLUG}`);
  await until('!!document.querySelector("#fm-highlights")', 'cold-start highlights on the home');
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#fm-highlights h2')].map(h => h.textContent)"), titles);
  assert.deepEqual(await page.evaluate(names('#fm-highlights', 'PUSH_PRIORITY')), ['Bánh mì nguyên cám', 'Fixture oat milk']);
  assert.deepEqual(await page.evaluate(names('#fm-highlights', 'SEASONAL')), ['Mật ong nguyên chất']);
  assert.deepEqual(await page.evaluate(names('#fm-highlights', 'NEW_ARRIVALS')), ['Dâu tươi', 'Cà phê rang xay']);
  assert.equal(await page.evaluate("document.querySelector('#fm-products').compareDocumentPosition(document.querySelector('#fm-highlights')) & 4"), 4, 'catalogue comes before highlights');
  assert.equal(/giảm giá|khuyến mãi|discount|sale|%/i.test(await page.evaluate("document.querySelector('#fm-highlights').innerText")), false, 'no discount labels');
  await page.evaluate("document.querySelector('#fm-highlights').scrollIntoView()");
  await until("[...document.querySelectorAll('#fm-highlights img')].every(img => img.naturalWidth > 0)", 'highlight images decoded');
  await shot('homepage-highlights');
  await page.evaluate('document.querySelector("#fm-highlights [data-highlight=SEASONAL] h3 button").click()');
  await until(`location.pathname + location.search === "/product/511?store=${STOREFRONT_SLUG}"`, 'a highlight card opens the product in its Store');
  checks.push('Home: three highlight sections after the catalogue, first-section deduplication, no discount labels, a card opens its product');

  // 1b. The old Store address now opens the Store's home, which shows the same three sections.
  const storeHome = `/customer-home?store=${STOREFRONT_SLUG}`;
  await page.call('Page.navigate', { url: origin + `/storefront?store=${STOREFRONT_SLUG}` });
  await until(`location.pathname + location.search === ${JSON.stringify(storeHome)}`, 'the Store address opens the Store home');
  await until('!!document.querySelector("#fm-highlights")', 'cold-start highlights on the Store home');
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#fm-highlights h2')].map(h => h.textContent)"), titles);
  assert.equal(await page.evaluate("document.querySelector('#fm-products').compareDocumentPosition(document.querySelector('#fm-highlights')) & 4"), 4, 'catalogue comes before highlights on the Store home');
  assert.equal(await page.evaluate("document.querySelectorAll('#fm-highlights .fm-product').length"), 5, 'five distinct products in the three sections');
  await page.evaluate("document.querySelector('#fm-highlights').scrollIntoView()");
  await until("[...document.querySelectorAll('#fm-highlights img')].every(img => img.naturalWidth > 0)", 'Store highlight images decoded');
  await shot('store-highlights');
  checks.push('Store address: the Store home with three highlight sections, five distinct products, images decoded');

  // 1c. Missing field (older backend or an active campaign) means no section.
  state.highlights = false;
  await openAsGuest(`/customer-home?store=${STOREFRONT_SLUG}`); await until('!!document.querySelector(".freshora-primary-button")', 'home without highlights');
  assert.equal(await page.evaluate(`!document.querySelector("${sections}")`), true, 'a home without the highlights field shows no section (missing means [])');
  await openAsGuest(storeHome); await has('Fixture oat milk');
  assert.equal(await page.evaluate(`!document.querySelector("${sections}")`), true, 'a Store home without the highlights field shows no section');
  checks.push('No highlights field: no section on the home or the Store page');

  // 2. A highlight card on the Store home: the existing versioned cart flow, no discount label.
  state.highlights = true; state.cartVersion = 0; state.cartQuantity = 0; // a fresh server cart at version 0 for this check
  await signOutLocally();
  await openAsGuest(storeHome);
  await has('Fixture Store');
  await clickText('Sign in');
  await until('location.pathname==="/login"', 'login page');
  await signInThroughForm('END_CUSTOMER');
  await until(`location.pathname + location.search === ${JSON.stringify(storeHome)}`, 'back on the Store home');
  await until('!!document.querySelector("#fm-highlights .fm-product")', 'highlight cards on the Store home');
  const honey = "[...document.querySelectorAll('#fm-highlights .fm-product')].find(card => card.innerText.includes('Mật ong nguyên chất'))";
  await until(`!!(${honey}) && !${honey}.querySelector('.fm-add-cart').disabled`, 'the highlight add button is enabled');
  const before = writes().length;
  const addHighlight = () => page.evaluate(`${honey}.querySelector('.fm-add-cart').click()`);
  await addHighlight();
  await has('The cart changed. Review it before trying again.');
  await until(`!!(${honey}) && !${honey}.querySelector('.fm-add-cart').disabled`, 'cart reloaded after the conflict');
  assert.equal(cartCalls().at(-1).method, 'GET', 'the conflict reloads the cart and does not replay the POST');
  await addHighlight();
  // The home confirms a successful add with its notice instead of the "Cart updated." line.
  await until(`document.querySelector('.freshora-add-notice[aria-label="Item added to cart"]')?.innerText.includes('Mật ong nguyên chất')`, 'the add is confirmed with the product name');
  assert.deepEqual(writes().slice(before).map(({ ifMatch, sent }) => [ifMatch, sent]), [
    ['"0"', { productId: RELATED_PRODUCT_ID, quantity: 1 }], ['"1"', { productId: RELATED_PRODUCT_ID, quantity: 1 }],
  ], 'the stale version is not replayed; the second add sends the strong version of the reloaded cart');
  assert.equal(await page.evaluate("[...document.querySelectorAll('#fm-highlights .fm-product')].some(card => /giảm giá|khuyến mãi|discount|%/i.test(card.innerText))"), false, 'no discount labels');
  state.highlights = false;
  checks.push('Highlight card adds to the Store cart through the existing versioned (If-Match) flow; a 409 reloads the cart and is not replayed');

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
  for (const target of [resolve(profile), ...(artifacts ? [resolve(artifacts)] : [])]) {
    if (dirname(target) === base && /^paspm-(customer-highlights|cart-preview)-/.test(basename(target))) {
      try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
    }
  }
}
