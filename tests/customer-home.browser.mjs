// Run with Vite serving locally: node --import tsx tests/customer-home.browser.mjs
// The customer home (/customer-home), driven in a real (headless) browser. Every Store, product, price and
// bundle on it comes from the public F09 API, answered here by the shared storefrontFixture():
//   1. the present design is shown with real data: header, navigation, introduction, product cards, Store choice;
//   2. the Store banner and icon, including unavailable media;
//   3. navigation: Store menu -> its home, category, product card -> product page, combo -> its Store;
//   4. search and Store-local category; loading/empty/error/partial-failure states; combos from the API;
//   5. a 390 px wide screen has no horizontal overflow; a signed-in End-Customer comes back to the home and adds.
// All API traffic is intercepted with fixtures, never a real backend, account or cart write.
// Any request outside the fixtures lands in `unexpected` and fails the test.
import assert from 'node:assert/strict';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { storefrontFixture, STOREFRONT_PRODUCT, STOREFRONT_PRODUCT_ID, STOREFRONT_SLUG, STOREFRONT_STORE,
  FEATURED_PRODUCT_ID, STOREFRONT_WITH_IMAGES, STOREFRONT_WITH_BROKEN_IMAGES } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-home-'));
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
const calls = [], unexpected = [], errors = [], checks = [], cartWrites = [];
// `stores`, `productsStatus` and `bundle` bend the shared fixture for the empty/error/partial/bundle states only.
const state = { mixedCategories: false, role: 'END_CUSTOMER', storeId: null, storefront: STOREFRONT_STORE, stores: null, productsStatus: 200, bundle: false, allZones: false, extraStores: false, homeStatus: 200, placements: false, highlights: false };
function allZoneFixtures() {
  const product = (id, extra = {}) => ({ ...STOREFRONT_PRODUCT, productId: id, name: `Fixture product ${id}`, imageUrl: '/images/catalogue-2026/oat-milk.png', ...extra });
  const placement = (type, blockNo, products, extra = {}) => ({ type, blockNo, startPosition: blockNo + 2, products, ...extra });
  return [
    ...['EXPIRY', 'SEASONAL', 'STOCK', 'PROMOTION'].map((name, index) => ({
      name, placements: [placement(name, 1, [product(940 + index), product(930 + index)])],
    })),
    { name: 'FBT', placements: [placement('FBT', 3, [product(901), product(902)])] },
    { name: 'BANNER', placements: [placement('BANNER', 2, [product(903), product(904)])] },
    { name: 'CROSS_SELL', placements: [placement('CROSS_SELL', 1, [product(905), product(906)])] },
    { name: 'BUNDLE', placements: Array.from({ length: 6 }, (_, i) => placement('BUNDLE', i + 1,
      i === 2 ? [] : i === 0 ? [product(910), product(917), product(916)] : [product(910 + i, i === 1 ? { availability: 'OUT_OF_STOCK' } : {})], i === 3 ? {} : { bundleKey: `fixture-key-${i}` })) },
  ];
}
const pixelPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const where = () => page.evaluate('location.pathname + location.search');
const text = () => page.evaluate('document.body.innerText');
const has = label => until(`document.body.innerText.includes(${JSON.stringify(label)})`, label);
const hasNot = label => until(`!document.body.innerText.includes(${JSON.stringify(label)})`, 'absent: ' + label);
async function openHome(width = 1440, path = `/customer-home?store=${STOREFRONT_SLUG}`) {
  await page.call('Emulation.setDeviceMetricsOverride', { width, height: width < 600 ? 844 : 1080, deviceScaleFactor: 1, mobile: width < 600 });
  await page.call('Page.navigate', { url: origin + path });
  await until(`location.pathname + location.search === ${JSON.stringify(path)}`, 'home URL');
}
/** The home without a Store is the Store directory. */
const openDirectory = () => openHome(1440, '/customer-home');
const directory = 'location.pathname + location.search === "/customer-home" && !!document.querySelector("#directory-title")';
async function followStoresLink() {
  await page.evaluate('document.querySelector(".customer-navigation a[href=\\"/customer-home\\"]").click()');
  await until(directory, 'the Stores link opens the Store directory');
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
async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' })
  });
  if (state.holdStores && url.pathname === '/api/storefront/stores') await state.holdStores;
  calls.push({ path: url.pathname, method: request.method, query: url.searchParams });
  if (request.method === 'POST' && /^\/api\/storefront\/[^/]+\/cart\/items$/.test(url.pathname)) {
    const ifMatch = Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'if-match')?.[1];
    cartWrites.push({ path: url.pathname, ifMatch, sent: JSON.parse(request.postData) });
    const cart = { cartId: 31, store: state.storefront, version: 1, currency: 'VND', updatedAt: null, subtotal: 32000.5,
      items: [{ itemId: 71, productId: STOREFRONT_PRODUCT_ID, name: STOREFRONT_PRODUCT.name, imageUrl: null, unit: 'carton', quantity: 1, unitPrice: 32000.5, lineTotal: 32000.5, state: 'AVAILABLE' }] };
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(cart)).toString('base64') });
  }
  if ([STOREFRONT_WITH_IMAGES.iconUrl, STOREFRONT_WITH_IMAGES.bannerUrl].includes(url.pathname)) {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: pixelPng });
  }
  let responseCode = 200, body, front;
  if (['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: state.storeId, status: 'ACTIVE', emailVerified: true };
  else if ([STOREFRONT_WITH_BROKEN_IMAGES.iconUrl, STOREFRONT_WITH_BROKEN_IMAGES.bannerUrl].includes(url.pathname)) {
    responseCode = 404; body = { error: 'Missing image fixture' };
  }
  else if (url.pathname === '/api/storefront/stores' && state.extraStores) body = [state.storefront, ...Array.from({ length: 7 }, (_, i) => ({ ...STOREFRONT_STORE, storeSlug: `extra-${i}`, name: `Extra Store ${i}` }))];
  else if (url.pathname === '/api/storefront/stores' && state.stores) ({ status: responseCode, body } = state.stores);
  else if (request.method === 'GET' && /^\/api\/storefront\/extra-\d+\/(category-shelves|products\/\d+\/(category-shelf|related-products))$/.test(url.pathname)) body = [];
  else if (/^\/api\/storefront\/extra-\d+\/(home|products)$/.test(url.pathname)) {
    const slug = url.pathname.split('/')[3];
    body = url.pathname.endsWith('/products') ? { items: [], page: 0, pageSize: 100, totalElements: 0 }
      : { store: { ...STOREFRONT_STORE, storeSlug: slug, name: slug }, campaignName: 'Fixture final Store campaign', fallbackType: slug === 'extra-6' ? null : 'DEFAULT_CATALOG', zones: slug === 'extra-6' ? allZoneFixtures() : [], catalog: [] };
  }
  else if (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/home` && state.homeStatus !== 200) { responseCode = state.homeStatus; body = { error: 'Private layout capacity error must not reach shoppers' }; }
  else if (state.allZones && /^\/api\/storefront\/[^/]+\/products\/9\d+$/.test(url.pathname)) {
    body = allZoneFixtures().flatMap(z => z.placements).flatMap(p => p.products).find(p => p.productId === Number(url.pathname.split('/').at(-1)));
    if (!body) { responseCode = 404; body = { error: 'Product not found' }; }
  }
  else if (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/products` && state.productsStatus !== 200) {
    responseCode = state.productsStatus; body = { error: 'Fixture products failure' };
  }
  else if (front = storefrontFixture(url.pathname, request.method, state.storefront, state.placements ? origin : undefined, state.highlights ? origin : undefined)) {
    responseCode = front.status; body = front.body;
    if (state.mixedCategories && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/products`) {
      const pantry = { ...STOREFRONT_PRODUCT, productId: 503, name: 'Fixture rice', category: { categoryId: 8, name: 'Pantry' } };
      body = { ...body, items: [STOREFRONT_PRODUCT, pantry], totalElements: 2 };
    }
    if (state.bundle && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/products` && url.searchParams.get('pageSize') === '100') {
      const page = Number(url.searchParams.get('page'));
      const item = page === 0 ? STOREFRONT_PRODUCT : { ...STOREFRONT_PRODUCT, productId: 503, category: { categoryId: 8, name: 'Pantry' } };
      body = { items: [item], page, pageSize: 100, totalElements: 101 };
    }
    if (state.bundle && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/home`) {
      body = { ...body, fallbackType: null, catalog: [], zones: [{ name: 'BUNDLE', placements: [{
        type: 'BUNDLE', blockNo: 1, startPosition: 1, bundleKey: 'bundle-key-1',
        products: [STOREFRONT_PRODUCT, { ...STOREFRONT_PRODUCT, productId: 502, name: 'Fixture granola', availability: 'OUT_OF_STOCK' }] }] }] };
    }
    if (state.allZones && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/home`) body = { ...body, fallbackType: null, catalog: [], zones: allZoneFixtures() };
  }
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
  // Keep the carousel still so slide checks do not race with the timer.
  await page.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

  const saveEvidence = async name => {
    const evidence = name.startsWith('homepage-featured') ? process.env.PASPM_PLACEMENT_EVIDENCE : process.env.PASPM_UX_EVIDENCE;
    if (!evidence) return;
    const screenshot = await page.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(evidence, name + '.png'), Buffer.from(screenshot.data, 'base64'));
  };

  // 1. A Store home, fed by the F09 fixture. It shows the Store named in the address.
  const storeHome = `/customer-home?store=${STOREFRONT_SLUG}`;
  const card = '#fm-products .fm-product';
  const ready = () => until(`!!document.querySelector('${card}')`, 'product card');
  // The introduction and the category chips keep their place while the Store loads, and no name is guessed.
  const heroBottom = () => page.evaluate("document.querySelector('.freshora-hero').getBoundingClientRect().bottom");
  for (const width of [390, 768, 1280, 1440]) {
    let releaseStores;
    state.holdStores = new Promise(resolve => { releaseStores = resolve; });
    await openHome(width);
    await until("!!document.querySelector('.freshora-hero')", 'Store pending');
    assert.equal(await page.evaluate("document.querySelector('#home-title').textContent"), '', 'no Store name before the answer');
    const loading = await heroBottom();
    releaseStores();
    state.holdStores = null;
    await ready();
    const loaded = await heroBottom();
    assert.ok(Math.abs(loaded - loading) <= 8, `the introduction moves the page at ${width}: ${loading} -> ${loaded}`);
  }
  for (const [selector, label] of [['.customer-header', 'header'], ['.customer-navigation', 'navigation bar'],
    ['.freshora-hero', 'introduction'], ['#fm-products', 'product section'],
    ['select[aria-label="Current store"]', 'Store choice'], ['.customer-footer', 'footer']]) {
    assert.equal(await page.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), true, 'Home section: ' + label);
  }
  assert.equal(await page.evaluate('!!document.querySelector(".fm-topbar")'), false, 'The customer header has no top bar');
  assert.equal(await page.evaluate('document.title'), 'PASPM | Stores, Brands & Everyday Favorites');
  const cardText = await page.evaluate(`document.querySelector('${card}').innerText`);
  for (const expected of [STOREFRONT_PRODUCT.name, 'Dairy', '32.001 ₫', '/ carton', 'Add']) assert.ok(cardText.includes(expected), 'Product card shows ' + expected + ': ' + cardText);
  assert.equal(await page.evaluate("document.querySelector('#fm-products-title').textContent"), 'Products at Fixture Store');
  assert.deepEqual(await page.evaluate(`[...document.querySelector('select[aria-label="Current store"]').options].map(o => o.textContent)`), ['Fixture Store']);
  assert.equal(await page.evaluate("!document.querySelector('#fm-categories,.fm-category-tabs')"), true);
  assert.ok(calls.some(call => call.method === 'GET' && call.path === '/api/storefront/stores'));
  assert.equal(await page.evaluate("[...document.querySelectorAll('.customer-header button')].filter(b=>b.innerText.trim()==='Sign in').length"), 1);
  await saveEvidence('after-home-header');
  const page1 = await text();
  assert.ok(page1.includes('1 product. Order online and collect at the store.'), 'The introduction shows the API product total');
  // Mock leftovers of the old design must not come back.
  for (const forbidden of ['Bản xem thử', 'minh họa', 'Ưu đãi', 'Mới trên', 'Thảo Điền', 'Ba Đình', 'Hải Châu', 'Ninh Kiều']) assert.ok(!page1.includes(forbidden), 'No mock copy: ' + forbidden);
  assert.equal(await page.evaluate('!document.querySelector("#fm-banner")'), true, 'No featured products from the catalog fallback');
  assert.equal(await page.evaluate('!document.querySelector("#fm-bundles")'), true, 'No combo section without a bundle placement');
  assert.equal(await page.evaluate('[...document.querySelectorAll(".fm-product img")].every(i=>!i.src.includes("/images/customer-home/fresh/"))'), true, 'Product pictures come from API products');
  // A guest cannot add: sign in first, and nothing is written to a cart.
  await clickText(`Add to cart ${STOREFRONT_PRODUCT.name}`);
  await until('location.pathname === "/login"', 'a guest is asked to sign in');
  assert.deepEqual(cartWrites, [], 'A guest writes no cart');
  checks.push('Present home design with Store, product and price data from the F09 fixture; a guest add asks to sign in');

  // 2. The Store's banner and icon, with their fallbacks, for each Store image state.
  const heroImage = 'document.querySelector(".freshora-hero-art img")';
  const logo = '.customer-directory-logo';
  for (const [mode, store] of [['available', STOREFRONT_WITH_IMAGES], ['null', STOREFRONT_STORE], ['broken', STOREFRONT_WITH_BROKEN_IMAGES]]) {
    state.storefront = store;
    await openHome();
    await ready();
    if (mode === 'available') {
      await until(`${heroImage}?.src.includes(${JSON.stringify(store.bannerUrl)}) && ${heroImage}.naturalWidth > 0`, 'Store banner decoded');
      await followStoresLink();
      await until(`document.querySelector('${logo} img[alt="Logo for Fixture Store"]')?.naturalWidth > 0`, 'Store icon decoded');
    } else {
      await until(`!!${heroImage} && !${heroImage}.src.includes('/api/public/stores/') && ${heroImage}.naturalWidth > 0`, 'default banner: ' + mode);
      await followStoresLink();
      await until(`document.querySelector('${logo} > svg.lucide-utensils-crossed[aria-hidden="true"]')?.getBoundingClientRect().width > 0`, 'Store industry fallback: ' + mode);
      assert.equal(await page.evaluate(`!document.querySelector('${logo} img')`), true, 'No Store icon image: ' + mode);
    }
    checks.push('Store banner and icon: ' + mode);
  }
  state.storefront = STOREFRONT_STORE;

  // 3. Navigation from the home.
  state.mixedCategories = true;
  await openHome();
  await ready();
  await followStoresLink();
  await until('!!document.querySelector(".customer-directory-card")', 'Store card');
  await page.evaluate('document.querySelector(".customer-directory-card").click()');
  await until(`location.pathname + location.search === "${storeHome}"`, 'picking a Store opens its home');
  await until('document.querySelector("#home-title")?.textContent === "Fixture Store"', 'Store heading');
  await clickText('Categories');
  await until(`document.querySelector('#fm-products').innerText.includes('Fixture rice')`, 'the other category is present before filtering');
  await clickText('Dairy');
  await until(`document.querySelectorAll('${card}').length === 1`, 'only the Dairy product remains');
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('${card}')].map(node => Number(node.dataset.productId))`), [STOREFRONT_PRODUCT_ID]);
  state.mixedCategories = false;
  await until("document.querySelector('.catalog-active-filters')?.innerText.includes('Dairy') && document.querySelector('#fm-products').innerText.includes('Fixture oat milk')", 'selected Store category');
  assert.ok(calls.some(call => call.path === `/api/storefront/${STOREFRONT_SLUG}/products`), 'The category filters the Store catalogue');
  await saveEvidence('after-store-category');
  await page.evaluate(`document.querySelector('${card} h3 button').click()`);
  await until(`location.pathname + location.search === "/product/${STOREFRONT_PRODUCT_ID}?store=${STOREFRONT_SLUG}"`, 'product page');
  await has(STOREFRONT_PRODUCT.name);
  checks.push('Home -> pick a Store -> category -> product page');

  // 4a. Search on the home.
  const found = count => until(`document.querySelectorAll('${card}').length === ${count}`, count + ' search results');
  await openHome();
  await ready();
  await setSearch('OAT'); await found(1);
  await setSearch('khong co'); await has('No products found'); await found(0);
  await clickText('Browse all products'); await found(1);
  await setSearch('sua'); await has('No products found'); await clickText('Browse all products'); await found(1);
  checks.push('Search (case and diacritics) and clearing it');

  // 4b. Loading is followed by empty, error, retry and partial-failure states.
  state.stores = json([]);
  await openHome();
  await has('Store not found');
  assert.equal(await page.evaluate('!!document.querySelector("#fm-products")'), false, 'no empty product section under the not-found state');
  await followStoresLink(); await has('No stores are open right now.');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-module]").length'), 0, 'No invented campaign placements');
  state.stores = json({ error: 'down' }, 503);
  await openHome();
  await has('We could not load the stores right now.');
  assert.equal(await page.evaluate('!document.querySelector(".fm-product")'), true);
  state.stores = null;
  await clickText('Try again'); await ready();
  state.productsStatus = 500;
  await openHome();
  await until('document.querySelector("#home-title")?.textContent === "Fixture Store" && !document.querySelector(".customer-loading")', 'Store shown despite product failure');
  await until('!!document.querySelector("#fm-main [role=alert]")', 'a partial failure is reported to the shopper');
  state.productsStatus = 200;
  await clickText('Try again'); await ready();
  await until('!document.querySelector("#fm-main [role=alert]")', 'product failure notice clears on recovery');
  checks.push('Empty, error + retry and partial-failure states');

  // 4c. Combos come from the BUNDLE placements of the Store homepage.
  state.bundle = true;
  await openHome();
  await until('!!document.querySelector("#fm-bundles .customer-combo-card")', 'combo card');
  assert.equal(await page.evaluate("document.querySelector('#home-title').textContent"), 'Fixture Store');
  const bundleText = await page.evaluate('document.querySelector("#fm-bundles").innerText');
  assert.equal(bundleText.includes('Fixture Store'), false, 'the Store is not repeated on combo cards');
  for (const expected of ['Combos', STOREFRONT_PRODUCT.name, 'Fixture granola', 'Out of Stock', 'Only in-stock products can be added.']) assert.ok(bundleText.includes(expected), 'Combo card shows ' + expected + ': ' + bundleText);
  await clickText('Categories');
  await until('[...document.querySelectorAll("#freshora-category-menu button")].some(b => b.textContent === "Pantry")', 'category from a later catalog page during an active campaign');
  await page.evaluate('document.querySelector("#fm-bundles .customer-combo-card-actions a").click()');
  await until(`location.pathname + location.search === "/storefront?store=${STOREFRONT_SLUG}&bundle=1"`, 'combo details open in their Store');
  await until('[...document.querySelectorAll("button")].some(b=>b.innerText.includes("Sign in to add combo"))', 'combo add stays on the combo page');
  state.bundle = false;
  checks.push('Combos open in their Store; categories include unplaced products from later catalog pages');

  // Complete layouts: >6 Stores, every shown zone, empty blocks and every banner product.
  state.allZones = true; state.extraStores = true;
  const eighth = '/customer-home?store=extra-6';
  const openEighth = async (width = 1440) => {
    await openHome(width);
    await until('document.querySelector(\'select[aria-label="Current store"]\')?.options.length === 8', 'eight Stores');
    await page.evaluate(`(()=>{const s=document.querySelector('select[aria-label="Current store"]');s.value='extra-6';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await until(`location.pathname + location.search === "${eighth}" && !!document.querySelector('#fm-bundles .customer-combo-card')`, 'layout of the eighth Store');
  };
  await openEighth();
  const zoneProducts = name => allZoneFixtures().find(zone => zone.name === name).placements;
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#fm-banner .fm-product')].map(p => Number(p.dataset.productId))"),
    zoneProducts('BANNER').flatMap(p => p.products.map(item => item.productId)), 'Every banner product follows server order');
  // A combo needs an issued key or two public products, so block 4 (one product, no key) is not one.
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#fm-bundles .customer-combo-card')].map(block=>({no:Number(block.dataset.placement),disabled:block.querySelector('.customer-combo-card-actions button').disabled}))`),
    [1, 2, 3, 5].map(no => ({ no, disabled: no === 2 || no === 3 })), 'The first four combos in server order; out-of-stock and empty blocks stay visible with disabled actions');
  await page.evaluate(`document.querySelector('#fm-bundles .customer-show-all').click()`);
  await until(`document.querySelectorAll('#fm-bundles .customer-combo-card').length === 5`, 'View all opens the other combos');
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#fm-bundles .customer-combo-card')].map(block=>Number(block.dataset.placement))`),
    [1, 2, 3, 5, 6], 'Every combo of the layout stays reachable, in server order');
  assert.equal(await page.evaluate(`[...document.querySelectorAll('.customer-combo-card [data-product-id], #fm-bundles li')].some(node => /Fixture product (901|902|905|906)/.test(node.textContent))`), false, 'FBT/CROSS_SELL never use the whole-bundle card');
  const assertLayout = async () => {
    // The layout has five combos and the home shows four at first.
    await page.evaluate(`document.querySelector('#fm-bundles .customer-show-all[aria-expanded=false]')?.click()`);
    await until(`document.querySelectorAll('#fm-bundles .customer-combo-card').length === 5`, 'all combos opened');
    const expected = allZoneFixtures().filter(zone => !['FBT', 'CROSS_SELL', 'STOCK'].includes(zone.name)).map(zone => ({
      name: zone.name,
      blocks: zone.name === 'BUNDLE' ? zone.placements.filter(block => block.bundleKey || block.products.length >= 2)
        .map(block => ({ no: block.blockNo, ids: block.products.map(product => product.productId) })) : [],
      ids: zone.name === 'BUNDLE' ? [] : zone.placements.flatMap(block => block.products.map(product => product.productId)),
    }));
    assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('main > section[data-module]')].map(section => ({
      name: section.dataset.module,
      blocks: [...section.querySelectorAll('[data-combo]')].map(card => ({
        no: Number(card.dataset.placement), ids: [...card.querySelectorAll('li[data-product-id]')].map(item => Number(item.dataset.productId))
      })),
      ids: [...section.querySelectorAll('.fm-product[data-product-id]')].map(item => Number(item.dataset.productId))
    }))`), expected, 'home sections, combo blocks and their products follow the API order');
  };
  await assertLayout();
  await saveEvidence('after-clean-recommendations');
  await page.evaluate("document.querySelector('#fm-banner .fm-picture-button').click()");
  await until('location.pathname === "/product/903"', 'banner detail navigation');
  await page.call('Page.navigate', { url: origin + '/product/905?store=extra-6' });
  await until('!!document.querySelector("[data-module=CROSS_SELL] .fm-product")', 'cross-sell on the product page');
  assert.equal(await page.evaluate("[...document.querySelectorAll('[data-module=CROSS_SELL] button, [data-module=FBT] button')].some(b => /combo/i.test(b.innerText))"), false, 'FBT/CROSS_SELL never use whole-bundle API');
  await page.evaluate("document.querySelector('[data-module=CROSS_SELL] .fm-picture-button').click()");
  await until('location.pathname === "/product/906"', 'cross-sell detail navigation');
  for (const width of [320, 390, 768, 1440]) {
    await openEighth(width);
    await assertLayout();
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Complete layouts fit ${width}px`);
    if (width === 390) {
      await page.evaluate("document.querySelector('.customer-combo-card').scrollIntoView()");
      await saveEvidence('after-clean-bundle-mobile');
    }
  }
  state.extraStores = false; state.allZones = false; state.homeStatus = 503;
  await openHome(); await ready();
  await hasNot('Private layout capacity');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-module]").length'), 0, 'No catalogue substituted as campaign recommendations');
  await until('!!document.querySelector("#fm-main [role=alert]")', 'a failed Store layout is reported to the shopper');
  await has('We could not load this store’s offers and picks.');
  state.homeStatus = 200; state.allZones = true;
  await clickText('Try again'); await ready();
  await until(`!document.querySelector('#fm-main [role=alert]') && !!document.querySelector('#fm-bundles .customer-combo-card') && !!document.querySelector('#fm-banner .fm-product')`, '503 alert disappears and both sections return');
  await assertLayout();
  checks.push('Shown zones, eighth Store, six bundle blocks, empty/missing-key blocks, banner/cross-sell detail links, 503 recovery, 320/390/768/1440px');

  // A campaign changes while the shopper remains on the page: returning to the tab
  // must re-read F09 and discard the previous campaign projection.
  state.allZones = true;
  await openHome(); await until('!!document.querySelector("#fm-bundles .customer-combo-card")', 'campaign shown');
  await sleep(1100);
  state.allZones = false;
  const reads = () => ['/home', '/products', '/stores'].map(end => calls.filter(call => call.path.split('?')[0].endsWith(end)).length);
  const [homes, catalogues, lists] = reads();
  await page.evaluate("window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange'))");
  await until('document.querySelectorAll("[data-module]").length === 0', 'tab return removes the ended campaign');
  assert.deepEqual(reads(), [homes + 1, catalogues + 1, lists], 'focus and visibility events trigger one reload, of the chosen Store only');
  checks.push('Returning to the tab removes an ended campaign without duplicate reads');
  state.placements = true;
  const startFeatured = calls.length;
  await openHome();
  const featuredName = '#fm-banner h3 button';
  const featuredPath = `/product/${FEATURED_PRODUCT_ID}?store=${STOREFRONT_SLUG}`;
  await until(`document.querySelector('${featuredName}')?.textContent==='Bánh mì nguyên cám'`, 'featured product from BANNER');
  assert.equal(await page.evaluate("document.querySelector('#fm-banner h2').textContent"), 'Featured products');
  assert.equal(await page.evaluate("document.querySelectorAll('#fm-banner .fm-product').length"), 1);
  assert.equal(calls.slice(startFeatured).filter(call => call.path === `/api/storefront/${STOREFRONT_SLUG}/home`).length, 1, 'Featured reuses the existing Store home read');
  await page.evaluate("document.querySelector('#fm-banner').scrollIntoView()");
  await until("document.querySelector('#fm-banner img')?.naturalWidth > 0", 'featured image decoded');
  await saveEvidence('homepage-featured');
  await page.evaluate(`document.querySelector('${featuredName}').click()`);
  await until(`location.pathname + location.search === ${JSON.stringify(featuredPath)} && document.querySelector('main h1')?.textContent==='Bánh mì nguyên cám'`, 'featured opens the product in its Store');
  await openHome(390);
  await until("!!document.querySelector('#fm-banner img')", 'featured on mobile');
  await page.evaluate("document.querySelector('#fm-banner').scrollIntoView()");
  await until("document.querySelector('#fm-banner img')?.naturalWidth > 0", 'mobile featured image decoded');
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
  await saveEvidence('homepage-featured-mobile');
  state.placements = false;
  checks.push('BANNER-only featured section, reused Store home read and Store-scoped product link');

  // 4d. Cold-start highlights: three sections after the catalogue, a product only in the first section it belongs to.
  state.highlights = true;
  await openHome();
  await until('!!document.querySelector("#fm-highlights")', 'cold-start highlights on the home');
  assert.equal(await page.evaluate("document.body.innerText.includes('Store picks')"), false);
  const titles = ['Priority to sell today', 'In season', 'New arrivals'];
  const section = key => `[...document.querySelectorAll('#fm-highlights [data-highlight="${key}"] h3 button')].map(a => a.textContent)`;
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#fm-highlights h2')].map(h => h.textContent)"), titles);
  assert.deepEqual(await page.evaluate(section('PUSH_PRIORITY')), ['Bánh mì nguyên cám', 'Fixture oat milk']);
  assert.deepEqual(await page.evaluate(section('SEASONAL')), ['Mật ong nguyên chất']);
  assert.deepEqual(await page.evaluate(section('NEW_ARRIVALS')), ['Dâu tươi', 'Cà phê rang xay']);
  assert.equal(await page.evaluate("document.querySelector('#fm-products').compareDocumentPosition(document.querySelector('#fm-highlights')) & 4"), 4, 'catalogue comes before highlights');
  assert.equal(/giảm giá|khuyến mãi|discount|%/i.test(await page.evaluate("document.querySelector('#fm-highlights').innerText")), false, 'no discount labels');
  await page.evaluate("document.querySelector('#fm-highlights').scrollIntoView()");
  await until("[...document.querySelectorAll('#fm-highlights img')].every(img => img.naturalWidth > 0)", 'highlight images decoded');
  await saveEvidence('homepage-highlights');
  await page.evaluate('document.querySelector("#fm-highlights [data-highlight=SEASONAL] h3 button").click()');
  await until(`location.pathname + location.search === "/product/511?store=${STOREFRONT_SLUG}"`, 'a highlight card opens the product in its Store');
  await page.call('Page.navigate', { url: origin + `/storefront?store=${STOREFRONT_SLUG}` });
  await until(`location.pathname + location.search === "${storeHome}" && !!document.querySelector("#fm-highlights")`, 'the old Store address opens the Store home');
  assert.equal(await page.evaluate("document.querySelectorAll('#fm-highlights .fm-product').length"), 5, 'five distinct products in the three sections');
  await until("[...document.querySelectorAll('#fm-highlights img')].every(img => img.naturalWidth > 0)", 'Store highlight images decoded');
  await saveEvidence('store-highlights');
  state.highlights = false;
  await openHome(); await ready();
  assert.equal(await page.evaluate('!document.querySelector("#fm-highlights,#shop-highlights")'), true, 'a home without the highlights field shows no section (missing means [])');
  checks.push('Cold-start highlights: three sections after the catalogue, also from the old Store address, first-section deduplication, no discount labels, none when the field is missing');

  // 5a. A narrow screen has no horizontal overflow.
  await openHome(390);
  await ready();
  const overflow = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  assert.ok(overflow <= 0, 'No horizontal overflow at 390 px: ' + overflow);
  await clickText('Open menu'); await until('document.querySelector(".customer-navigation").getClientRects().length > 0', 'mobile menu');
  checks.push('390 px width: no horizontal overflow, menu opens');

  // 5b. A signed-in End-Customer comes back to the home; an add goes to the cart of the Store shown.
  await openHome();
  await signOutLocally();
  await openDirectory();
  await clickText('Sign in');
  await until('location.pathname === "/login"', 'login page');
  assert.equal(await where(), '/login', 'Login from the home has no Store to return to');
  await signInThroughForm('END_CUSTOMER');
  await until(`${directory} && !!document.querySelector('.customer-directory-card')`, 'End-Customer lands on /customer-home');
  await page.evaluate('document.querySelector(".customer-directory-card").click()');
  await until(`location.pathname + location.search === "${storeHome}" && !!document.querySelector('${card}')`, 'the Store home after sign-in');
  assert.equal(await page.evaluate('!document.querySelector("#fm-join")'), true, 'Join banner hidden when signed in');
  await hasNot('Tạo tài khoản');
  await hasNot('Create account');
  assert.equal(await page.evaluate("[...document.querySelectorAll('.customer-header button')].some(b=>b.innerText.trim()==='Sign in')"), false);
  await until(`!document.querySelector('${card} .fm-add-cart').disabled`, 'add is enabled');
  await clickText(`Add to cart ${STOREFRONT_PRODUCT.name}`);
  await until('!!document.querySelector(".freshora-add-notice")', 'add confirmation');
  assert.deepEqual(cartWrites, [{ path: `/api/storefront/${STOREFRONT_SLUG}/cart/items`, ifMatch: '"0"', sent: { productId: STOREFRONT_PRODUCT_ID, quantity: 1 } }], 'One versioned write to the shown Store cart');
  checks.push('End-Customer signs in from the home, comes back to it and adds to that Store cart');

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
  if (dirname(target) === base && basename(target).startsWith('paspm-customer-home-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
