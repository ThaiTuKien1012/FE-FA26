// Run with Vite serving locally: node --import tsx tests/customer-resume.browser.mjs
// Post-login return paths, driven in a real (headless) browser:
//   1. a guest opens a storefront product URL, signs in as End-Customer and lands on the same Store and product;
//   2. a guest opens the Store storefront URL, signs in as End-Customer and lands on the same Store;
//   3. a guest opens a F06 run URL, signs in as Merchandiser and returns to the same F06 run;
//   4. a guest opens a F06 run URL, signs in as End-Customer and is NOT sent to F06 (customer destination wins).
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
import { policy, runSummary } from './f06.fixtures.ts';
import { conversionRequestFixture, conversionRunFixture } from './f05.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-resume-'));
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
  state.role = role; state.storeId = ['MERCHANDISER', 'STORE_ADMIN'].includes(role) ? 1 : null;
  await until('!!document.querySelector("#identifier")', 'Sign-in form');
  await setValue('identifier', 'fixture@example.invalid'); await setValue('passcode', 'Fixture-password-2026!');
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
}
// A guest has no session, so a stale one from an earlier scenario must be gone before the next scenario.
async function signOutLocally() {
  await page.evaluate('localStorage.clear();sessionStorage.clear()');
  await page.call('Network.clearBrowserCookies');
}
async function checkRecommendationReturn() {
  const path = '/recommendations?miningRunId=42';
  for (const role of ['MERCHANDISER', 'STORE_ADMIN', 'END_CUSTOMER']) {
    await signOutLocally();
    await openAsGuest(path);
    await until(`location.pathname === '/login' && new URLSearchParams(location.search).get('returnTo') === ${JSON.stringify(path)}`, 'Login URL carries the F06 returnTo');
    await signInThroughForm(role);
    if (role === 'END_CUSTOMER') {
      await until(`location.pathname === '/customer-home' && !!document.querySelector('[aria-label="Account menu"]')`, 'End-Customer lands on Storefront');
    } else {
      await until(`location.pathname + location.search === ${JSON.stringify(path)}`, role + ' returns to selected F06 run');
      await until('!!document.querySelector("#f06-dashboard-title,#f06-ranked-source-title")', 'F06 recommendations render');
    }
  }
  checks.push('F06 return URL preserves the selected run for both staff roles; End-Customer opens Storefront');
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
  else if (url.pathname === '/api/recommendations/summary') body = { ...runSummary(), miningRunId: Number(url.searchParams.get('miningRunId')) };
  // The F06 run screen reads the analysis list and detail, the selected run, its recommendations and the expiry alerts (all empty pages).
  else if (url.pathname === '/api/mining/requests') body = { items: [{ ...conversionRequestFixture('WHOLE_UNIT_HALF_UP', 'FAILED', state.storeId), comparisonStatus: 'FAILED', requestId: 17 }], page: 0, pageSize: 20, totalElements: 1 };
  else if (url.pathname === '/api/mining/requests/17') body = { ...conversionRequestFixture('WHOLE_UNIT_HALF_UP', 'FAILED', state.storeId), comparisonStatus: 'FAILED', requestId: 17 };
  else if (/^\/api\/mining\/runs\/\d+$/.test(url.pathname)) body = { ...conversionRunFixture('WHOLE_UNIT_HALF_UP', 'COMPLETED', state.storeId), runId: Number(url.pathname.split('/').at(-1)), requestId: 17 };
  else if (url.pathname === '/api/recommendations') body = { items: [], page: Number(url.searchParams.get('page') || 0), pageSize: Number(url.searchParams.get('pageSize') || 20), totalElements: 0, ordering: 'RANKED_WITHIN_SOURCE_RUN' };
  else if (url.pathname === '/api/recommendations/expiry-push') body = { items: [], page: 0, pageSize: Number(url.searchParams.get('pageSize') || 20), totalElements: 0, asOfDate: '2026-11-26', timeZone: 'Asia/Ho_Chi_Minh', checkedAt: '2026-11-25T17:00:00Z', warnings: [] };
  else { unexpected.push(request.method + ' ' + url.pathname + url.search); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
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
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });

  if (process.argv.includes('--return-urls')) {
    for (const [query, destination] of [
      [`returnProduct=${STOREFRONT_PRODUCT_ID}`, `/product/${STOREFRONT_PRODUCT_ID}?store=${STOREFRONT_SLUG}`],
      ['returnCart=1', `/cart?store=${STOREFRONT_SLUG}`],
    ]) {
      await openAsGuest(`/login?returnStore=${STOREFRONT_SLUG}&${query}`);
      await signInThroughForm('END_CUSTOMER');
      await until(`location.pathname + location.search === ${JSON.stringify(destination)}`, 'End-Customer returns to ' + destination);
      await signOutLocally();
    }
    checks.push('End-Customer sign-in preserves scoped product and cart return URLs');
    await checkRecommendationReturn();
  } else {
  // Branding uses the actual image when it loads and the same default for null and 404 images.
  const brandingHome = `/storefront?store=${STOREFRONT_SLUG}`;
  const storeHome = `/customer-home?store=${STOREFRONT_SLUG}`;
  const iconSelector = '.customer-directory-logo img[alt="Logo for Fixture Store"]';
  const bannerSelector = '.freshora-hero-art img.freshora-hero-store-image';
  const loaded = selector => `document.querySelector(${JSON.stringify(selector)})?.naturalWidth > 0`;
  for (const [mode, store] of [['available', STOREFRONT_WITH_IMAGES], ['null', STOREFRONT_STORE], ['broken', STOREFRONT_WITH_BROKEN_IMAGES]]) {
    state.storefront = store;
    const firstCall = calls.length;
    await openAsGuest('/cart');
    await has('Sign in to view your carts');
    // The Store page address now opens that Store's home.
    await page.call('Page.navigate', { url: origin + brandingHome });
    await until(`location.pathname + location.search === ${JSON.stringify(storeHome)}`, 'the Store page address opens the Store home: ' + mode);
    await until('document.querySelector("#home-title")?.textContent === "Fixture Store"', 'Store heading: ' + mode);
    // The banner is on the Store home; the Store icon is on its card in the directory, behind the Stores link.
    if (mode === 'available') await until(loaded(bannerSelector), 'Decoded Store banner');
    else await until(`!document.querySelector(${JSON.stringify(bannerSelector)}) && ${loaded('.freshora-hero-art img')}`, 'Default Store banner: ' + mode);
    await page.evaluate('document.querySelector(".customer-navigation a[href=\\"/customer-home\\"]").click()');
    await until('location.pathname + location.search === "/customer-home" && !!document.querySelector(".customer-directory-card")', 'the Stores link opens the directory: ' + mode);
    if (mode === 'available') {
      await until(loaded(iconSelector), 'Decoded Store icon');
    } else {
      await until('document.querySelector(".customer-directory-logo > svg.lucide-utensils-crossed[aria-hidden=true]")?.getBoundingClientRect().width > 0', 'Default Store icon: ' + mode);
      assert.equal(await page.evaluate(`!document.querySelector(${JSON.stringify(iconSelector)})`), true);
    }
    const requests = calls.slice(firstCall);
    if (mode === 'null') assert.ok(requests.every(call => !call.path.startsWith('/api/public/stores/')));
    if (mode === 'broken') {
      assert.ok(requests.some(call => call.path === store.iconUrl), 'Broken icon was attempted');
      assert.ok(requests.some(call => call.path === store.bannerUrl), 'Broken banner was attempted');
    }
    checks.push('Storefront branding: ' + mode);
  }
  state.storefront = STOREFRONT_STORE;

  // 1. Guest on a storefront product page -> sign in as End-Customer -> same Store and product.
  const productPath = `/product/${STOREFRONT_PRODUCT_ID}?store=${STOREFRONT_SLUG}`;
  await openAsGuest(productPath);
  await has(STOREFRONT_PRODUCT.name);
  await until("!document.body.innerText.includes('Loading recommendations…')", 'empty recommendations finished loading');
  assert.ok(calls.some(call => call.path === `/api/storefront/${STOREFRONT_SLUG}/home`));
  assert.equal(await page.evaluate("!document.querySelector('#product-fbt-title,#product-cross-sell-title')"), true, 'Hide both sections without placements');
  state.placements = true;
  await openAsGuest(productPath);
  await has('Frequently bought together');
  await clickText('Sign in');
  await until('location.pathname==="/login"', 'login page');
  assert.equal(await where(), `/login?returnStore=${STOREFRONT_SLUG}&returnProduct=${STOREFRONT_PRODUCT_ID}`, 'Login URL remembers the Store and product');
  await signInThroughForm('END_CUSTOMER');
  await until(`location.pathname + location.search === ${JSON.stringify(productPath)}`, 'back on the product page');
  await has(STOREFRONT_PRODUCT.name);
  assert.equal(await page.evaluate('!document.querySelector("#identifier")'), true, 'Sign-in form is gone');
  checks.push('Guest product URL -> login -> End-Customer returns to the same Store and product');

  const fbt = 'section[aria-labelledby="product-fbt-title"]';
  const crossSell = 'section[aria-labelledby="product-cross-sell-title"]';
  await has('Frequently bought together'); await has('You may also like');
  const productLinks = selector => page.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector + ' h3 a')})].map(link => [link.textContent, link.getAttribute('href')])`);
  assert.deepEqual(await productLinks(fbt), [
    ['Mật ong nguyên chất', `/product/${RELATED_PRODUCT_ID}?store=${STOREFRONT_SLUG}`],
    ['Dâu tươi', `/product/${UNAVAILABLE_RELATED_PRODUCT_ID}?store=${STOREFRONT_SLUG}`],
  ]);
  assert.deepEqual(await productLinks(crossSell), [['Cà phê rang xay', `/product/${CROSS_SELL_PRODUCT_ID}?store=${STOREFRONT_SLUG}`]]);
  const fbtText = await page.evaluate(`document.querySelector(${JSON.stringify(fbt)}).innerText`);
  for (const expected of ['39.000 ₫', '42.000 ₫', 'In stock', 'Out of stock']) assert.ok(fbtText.includes(expected), expected);
  assert.equal(await page.evaluate("document.querySelector('button[aria-label=\"Add Dâu tươi to cart\"]').disabled"), true);
  const cartCalls = () => calls.filter(call => call.path.startsWith(`/api/storefront/${STOREFRONT_SLUG}/cart`));
  const writes = () => cartCalls().filter(call => call.method === 'POST');
  await clickText('Add Mật ong nguyên chất to cart');
  await has('The cart changed. Review it before trying again.');
  await until(`!!(${buttonByLabel('Add Mật ong nguyên chất to cart')})`, 'cart reloaded after conflict');
  assert.equal(writes().length, 1, 'conflict does not replay the POST');
  assert.equal(cartCalls().at(-1).method, 'GET');
  await clickText('Add Mật ong nguyên chất to cart');
  await has('Cart updated.');
  assert.deepEqual(writes().map(({ ifMatch, sent }) => [ifMatch, sent]), [
    ['"0"', { productId: RELATED_PRODUCT_ID, quantity: 1 }], ['"1"', { productId: RELATED_PRODUCT_ID, quantity: 1 }],
  ]);
  await until("!!document.querySelector('button[aria-label=\"Open cart (1)\"]')", 'updated cart count');
  await page.evaluate(`document.querySelector(${JSON.stringify(fbt)}).scrollIntoView()`);
  await until(`[...document.querySelectorAll(${JSON.stringify(fbt + ' img, ' + crossSell + ' img')})].every(image=>image.naturalWidth>0)`, 'related images decoded');
  if (process.env.PASPM_PLACEMENT_EVIDENCE) {
    const screenshot = await page.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(process.env.PASPM_PLACEMENT_EVIDENCE, 'product-related-cart.png'), Buffer.from(screenshot.data, 'base64'));
  }
  state.placements = false;
  checks.push('Related products follow current placement membership, mark unavailable stock, and use the versioned Store cart');

  // 2. Guest on the Store storefront -> sign in as End-Customer -> same Store.
  await signOutLocally();
  const storePath = `/storefront?store=${STOREFRONT_SLUG}`;
  await openAsGuest(storeHome);
  await has('Fixture Store');
  await clickText('Sign in');
  await until('location.pathname==="/login"', 'login page');
  assert.equal(await where(), `/login?returnStore=${STOREFRONT_SLUG}&returnHome=1`, 'Login URL remembers the Store');
  await signInThroughForm('END_CUSTOMER');
  await until(`location.pathname + location.search === ${JSON.stringify(storeHome)}`, 'back on the Store storefront');
  checks.push('Guest Store storefront URL -> login -> End-Customer returns to the same Store');


  // Full F10 page uses the same server cart, supports clear, and restores its URL after sign-in.
  await clickText(`Add to cart ${STOREFRONT_PRODUCT.name}`); // the card button on the Store home
  await until('!!document.querySelector(".fm-cart-trigger") && document.querySelector(".fm-cart-trigger").getAttribute("aria-label").includes("(1)")', 'cart badge after server add');
  await clickText('Open cart (1)');
  await clickText('View full cart');
  await until(`location.pathname + location.search === ${JSON.stringify(`/cart?store=${STOREFRONT_SLUG}`)}`, 'full cart route');
  await has('21.001 ₫');
  await clickText(`Increase quantity of ${STOREFRONT_PRODUCT.name}`);
  await has('42.001 ₫');
  for (const width of [1440, 768, 390]) {
    await page.call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Filled cart fits ${width}px`);
    if (artifacts) {
      const shot = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(join(artifacts, `cart-${width}.png`), Buffer.from(shot.data, 'base64'));
    }
  }
  await clickText('Clear cart');
  await clickText('Cancel');
  assert.equal(cartWrites.filter(call => call.method === 'DELETE').length, 0, 'Cancel leaves the server cart untouched');
  await clickText('Clear cart');
  await clickText('Remove all');
  await has('Your cart is empty.');
  assert.equal(cartWrites.at(-1).path, `/api/storefront/${STOREFRONT_SLUG}/cart`);
  assert.equal(cartWrites.at(-1).method, 'DELETE');
  for (const width of [1440, 768, 390]) {
    await page.call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Cart fits ${width}px`);
  }
  await signOutLocally();
  await openAsGuest(`/cart?store=${STOREFRONT_SLUG}`);
  await has('Sign in to view your cart');
  await clickText('Sign in');
  await until('location.pathname==="/login"', 'cart sign-in');
  assert.equal(await where(), `/login?returnStore=${STOREFRONT_SLUG}&returnCart=1`);
  await signInThroughForm('END_CUSTOMER');
  await until(`location.pathname + location.search === ${JSON.stringify(`/cart?store=${STOREFRONT_SLUG}`)}`, 'return to full cart');
  await has('Your cart is empty.');
  checks.push('F10 server cart add, quantity edit, HALF_UP totals, clear confirmation/cancel, responsive full page, and sign-in return');

  state.bundle = true;
  await page.evaluate(`history.pushState({}, '', ${JSON.stringify(storePath)}); window.dispatchEvent(new Event('popstate'))`);
  await until('document.querySelector("#fm-bundles-title")?.textContent === "Combos"', 'combo section'); // Store home combo cards: add or open the combo detail page
  await until(`!!document.querySelector('[data-combo="1"] a[href="${storePath}&bundle=1"]')`, 'combo detail link');
  await page.evaluate(`document.querySelector('[data-combo="1"] a[href="${storePath}&bundle=1"]').click()`);
  await until(`location.pathname + location.search === ${JSON.stringify(storePath + '&bundle=1')}`, 'combo page');
  await has('Everything in this combo');
  await clickText('Add combo to cart');
  const bundleNotice = 'aside[role="alert"][aria-label="Combo cart update"]';
  await until(`document.querySelector(${JSON.stringify(bundleNotice)})?.innerText.includes('1 of 2 items added to your cart.')`, 'partial bundle totals');
  assert.match(await page.evaluate(`document.querySelector(${JSON.stringify(bundleNotice)}).innerText`), /Not added:\s*Fixture bread/);
  assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(bundleNotice + ' [aria-label="Items added to your cart"] [title]')})?.title`), STOREFRONT_PRODUCT.name);
  await clickText('View cart');
  await has('Added from a combo');
  await clickText(`Remove ${STOREFRONT_PRODUCT.name}`);
  await has('Your cart is empty.');
  assert.match(cartWrites.at(-1).path, /\/items\/71$/);
  state.bundle = false;
  checks.push('F10 whole-bundle key, visible partial success/skipped component, provenance label and independent line removal');

  const guestStorefront = 'location.pathname==="/customer-home" && !location.search && !!document.querySelector(".customer-directory .customer-sign-in") && !document.querySelector("dialog[open]")';
  await clickText('Account menu');
  await page.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const historyKey = "localStorage.getItem('paspm.views.v1')";
  const savedViews = JSON.stringify({ owner: 'user:12', stores: { [STOREFRONT_SLUG]: [{ id: STOREFRONT_PRODUCT_ID, time: Date.now() }] } });
  await page.evaluate(`localStorage.setItem('paspm.views.v1', ${JSON.stringify(savedViews)})`);
  assert.equal(await page.evaluate(historyKey), savedViews, 'account viewing history exists before sign-out');
  await clickText('Sign out');
  await until(guestStorefront, 'Guest Storefront after customer logout');
  assert.equal(await page.evaluate(historyKey), null, 'sign-out removes the account history from localStorage');
  await has('Signed out successfully.');
  assert.equal(await page.evaluate(`(() => {
    const signIn = document.querySelector('.customer-sign-in');
    const button = signIn.getBoundingClientRect();
    const toast = document.querySelector('[data-session-toast]').getBoundingClientRect();
    return (toast.top >= button.bottom || toast.bottom <= button.top) &&
      signIn.contains(document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2));
  })()`), true, 'Sign in stays unobstructed during the phone sign-out notice');
  // Wider screens show the notice below the header, clear of Search, the cart and Sign in.
  for (const width of [768, 1024, 1440]) {
    await page.call('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.deepEqual(await page.evaluate(`(() => {
      const header = document.querySelector('.customer-header-bar').getBoundingClientRect();
      const toast = document.querySelector('[data-session-toast]').getBoundingClientRect();
      const covered = ['.fm-search>button', '.customer-header-action', '.customer-sign-in'].filter(selector => {
        const node = document.querySelector('.customer-header ' + selector), r = node.getBoundingClientRect();
        return !node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      return { belowHeader: toast.top >= header.bottom, covered };
    })()`), { belowHeader: true, covered: [] }, `the sign-out notice at ${width}px`);
  }
  await page.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.ok(calls.some(call => call.path === '/api/auth/logout' && call.method === 'POST'));
  checks.push('End-Customer logout returns to Guest Storefront with success notice');

  await checkRecommendationReturn();

  await clickText('Account menu');
  await clickText('Profile & Security');
  await until('location.pathname === "/profile" && [...document.querySelectorAll("h1,h2")].some(heading => heading.textContent.trim() === "Profile & Security")', 'customer profile heading');
  await clickText('Sign out all devices');
  await until('!!document.querySelector("dialog")', 'sign-out-all confirmation');
  await page.evaluate("[...document.querySelectorAll('dialog button')].find(button=>button.textContent.trim()==='Sign out all devices').click()");
  await until(guestStorefront, 'Guest Storefront after sign-out-all');
  await has('Signed out from all devices.');
  assert.ok(calls.some(call => call.path === '/api/auth/logout-all' && call.method === 'POST'));
  checks.push('End-Customer sign-out-all returns to Guest Storefront with success notice');
  }

  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0, artifacts }, null, 2));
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
  if (dirname(target) === base && basename(target).startsWith('paspm-customer-resume-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
