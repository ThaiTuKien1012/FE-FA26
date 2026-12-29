// Run with Vite serving locally: node --import tsx tests/customer-home.browser.mjs
// The customer home (/customer-home), driven in a real (headless) browser. Every Store, product, price and
// bundle on it comes from the public F09 API, answered here by the shared storefrontFixture():
//   1. the customer design is shown with real data: header, navigation, introduction, product cards, Store cards;
//   2. Store cards (icon/banner behaviour), including unavailable media;
//   3. navigation: Store card -> storefront, back to the home, product card -> product page, bundle -> its Store;
//   4. search, Store-local category and saved filters; loading/empty/error/partial-failure states; bundles from the API;
//   5. a 390 px wide screen has no horizontal overflow; a signed-in End-Customer keeps the home (no join banner).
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
const calls = [], unexpected = [], errors = [], checks = [];
// `stores`, `productsStatus` and `bundle` bend the shared fixture for the empty/error/partial/bundle states only.
const state = { role: 'END_CUSTOMER', storeId: null, storefront: STOREFRONT_STORE, stores: null, productsStatus: 200, bundle: false, allZones: false, extraStores: false, homeStatus: 200, placements: false, highlights: false };
function allZoneFixtures() {
  const product = (id, extra = {}) => ({ ...STOREFRONT_PRODUCT, productId: id, name: `Fixture product ${id}`, imageUrl: '/images/catalogue-2026/oat-milk.png', ...extra });
  const placement = (type, blockNo, products, extra = {}) => ({ type, blockNo, startPosition: blockNo + 2, products, ...extra });
  return [
    { name: 'FBT', placements: [placement('FBT', 3, [product(901), product(902)])] },
    { name: 'BANNER', placements: [placement('BANNER', 2, [product(903), product(904)])] },
    { name: 'CROSS_SELL', placements: [placement('CROSS_SELL', 1, [product(905), product(906)])] },
    { name: 'BUNDLE', placements: Array.from({ length: 6 }, (_, i) => placement('BUNDLE', i + 1,
      i === 2 ? [] : [product(910 + i, i === 1 ? { availability: 'OUT_OF_STOCK' } : {})], i === 3 ? {} : { bundleKey: `fixture-key-${i}` })) },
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
  await page.evaluate('(()=>{const e=document.querySelector("input[aria-label=\\"Tìm sản phẩm\\"]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' + JSON.stringify(value) + ');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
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
  calls.push({ path: url.pathname, method: request.method, query: url.searchParams });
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
const bannerImage = id => `document.querySelector('[data-banner-id="store-${STOREFRONT_SLUG}"] img')`;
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

  // 1. The restored design, fed by the F09 fixture.
  await openHome();
  await until('!!document.querySelector(".fm-product")', 'product card');
  for (const [selector, label] of [['.fm-header', 'header'], ['.customer-navigation', 'navigation bar'],
    ['.customer-hero', 'introduction'], ['#fm-products', 'product section'],
    ['#fm-stores', 'Store section'], ['#fm-recommendations', 'campaign section'], ['.customer-footer', 'footer']]) {
    assert.equal(await page.evaluate(`!!document.querySelector(${JSON.stringify(selector)})`), true, 'Restored section: ' + label);
  }
  assert.equal(await page.evaluate('!!document.querySelector(".fm-topbar")'), false, 'The customer header has no top bar');
  assert.equal(await page.evaluate('document.title'), 'PASPM | Stores, Brands & Everyday Favorites');
  const card = await page.evaluate('document.querySelector(".fm-product").innerText');
  for (const expected of [STOREFRONT_PRODUCT.name, 'Dairy', 'Bán tại Fixture Store', '32.001 ₫', 'Xem sản phẩm']) assert.ok(card.includes(expected), 'Product card shows ' + expected + ': ' + card);
  assert.equal(await page.evaluate('!document.querySelector(".fm-add-cart")'), true, 'The home has no add-to-cart: a cart belongs to one Store');
  assert.equal(await page.evaluate("document.querySelector('#fm-stores h2')?.textContent"), 'Cửa hàng của bạn');
  assert.equal(await page.evaluate("!document.querySelector('#fm-categories,.fm-category-tabs') && (document.querySelector('#fm-stores').compareDocumentPosition(document.querySelector('#fm-products')) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0"), true);
  assert.ok(calls.some(call => call.method === 'GET' && call.path === '/api/storefront/stores'));
  assert.equal(await page.evaluate("[...document.querySelectorAll('.fm-header button')].filter(b=>b.innerText.trim()==='Đăng nhập').length"), 1);
  await saveEvidence('after-home-header');
  await page.evaluate("document.querySelector('#fm-stores').scrollIntoView()");
  await saveEvidence('after-home-directory');
  const page1 = await text();
  assert.ok(page1.includes('1 sản phẩm'), 'Store card shows the API product total');
  // Mock leftovers of the old design must not come back.
  for (const forbidden of ['Bản xem thử', 'minh họa', 'Ưu đãi', 'Mới trên', 'Thảo Điền', 'Ba Đình', 'Hải Châu', 'Ninh Kiều']) assert.ok(!page1.includes(forbidden), 'No mock copy: ' + forbidden);
  assert.equal(await page.evaluate('!document.querySelector("#fm-featured")'), true, 'No featured products from the catalog fallback');
  assert.equal(await page.evaluate('!document.querySelector("#fm-bundles")'), true, 'No bundle section without a bundle placement');
  assert.equal(await page.evaluate('[...document.querySelectorAll(".fm-product img")].every(i=>!i.src.includes("/images/customer-home/fresh/"))'), true, 'Product pictures come from API products');
  checks.push('Restored homepage design with Store, product and price data from the F09 fixture');

  // 2. Store card icon/banner behaviour and the hero banner fallback, for each Store image state.
  const cardIcon = 'img[alt="Biểu tượng Fixture Store"]';
  const cardBanner = 'img[alt="Ảnh bìa Fixture Store"]';
  const loaded = selector => `document.querySelector(${JSON.stringify('.home-store-card ' + selector)})?.naturalWidth > 0`;
  for (const [mode, store] of [['available', STOREFRONT_WITH_IMAGES], ['null', STOREFRONT_STORE], ['broken', STOREFRONT_WITH_BROKEN_IMAGES]]) {
    state.storefront = store;
    await openHome();
    await until('!!document.querySelector(".home-store-card")', 'Store card: ' + mode);
    if (mode === 'available') {
      await until(`${loaded(cardIcon)} && ${loaded(cardBanner)}`, 'Store card icon and banner decoded');
    } else {
      await until(`document.querySelector('.home-store-card .customer-store-copy > span[aria-hidden="true"]')?.textContent === 'F'`, 'Store initial fallback: ' + mode);
      await until(`!document.querySelector(${JSON.stringify('.home-store-card ' + cardBanner)})`, 'No Store card banner: ' + mode);
    }
    checks.push('Store images and hero banner: ' + mode);
  }
  state.storefront = STOREFRONT_STORE;

  // 3. Navigation from the home.
  await openHome();
  await until('!!document.querySelector(".home-store-card")', 'Store card');
  await page.evaluate('document.querySelector(".home-store-card").click()');
  await until(`location.pathname + location.search === "/storefront?store=${STOREFRONT_SLUG}"`, 'Store storefront');
  await until('document.querySelector("#shop-main h1")?.textContent === "Fixture Store"', 'Store heading');
  await until("!!document.querySelector('#shop-products select[aria-label=\"Danh mục sản phẩm\"] option[value=\"7\"]')", 'category from Store products');
  const from = calls.length;
  await page.evaluate(`(()=>{const select=document.querySelector('#shop-products select[aria-label="Danh mục sản phẩm"]');select.value='7';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until("document.querySelector('#shop-products select').value==='7' && document.querySelector('#shop-products').innerText.includes('Fixture oat milk')", 'selected Store category');
  assert.ok(calls.slice(from).some(call=>call.path===`/api/storefront/${STOREFRONT_SLUG}/products` && call.query.get('categoryId')==='7'));
  await page.evaluate("document.querySelector('#shop-products').scrollIntoView()");
  await saveEvidence('after-store-category');
  await clickText('Các cửa hàng');
  await until('location.pathname === "/customer-home" && !!document.querySelector(".home-store-card")', 'back on the home');
  await page.evaluate('document.querySelector(".fm-view-product").click()');
  await until(`location.pathname + location.search === "/product/${STOREFRONT_PRODUCT_ID}?store=${STOREFRONT_SLUG}"`, 'product page');
  await has(STOREFRONT_PRODUCT.name);
  checks.push('Home -> Store -> back to home -> product page');

  // 4a. Search, Store and saved filters on the home.
  await openHome();
  await until('!!document.querySelector(".fm-product")', 'product card');
  await setSearch('OAT'); await until('document.querySelectorAll("#fm-products .fm-product").length === 1', 'case-insensitive search');
  await setSearch('khong co'); await has('Không tìm thấy sản phẩm');
  assert.equal(await page.evaluate('document.querySelectorAll(".fm-product").length'), 0);
  await clickText('Xóa bộ lọc'); await until('document.querySelectorAll(".fm-product").length === 1', 'filters cleared');
  await setSearch('sua'); await has('Không tìm thấy sản phẩm'); await clickText('Xóa bộ lọc');
  await clickText(`Lưu ${STOREFRONT_PRODUCT.name}`);
  await until(`!!document.querySelector('button[aria-label="Sản phẩm đã lưu (1)"]')`, 'saved count');
  await clickText('Sản phẩm đã lưu (1)'); await until('document.querySelectorAll(".fm-product").length === 1', 'saved only');
  await clickText('Sản phẩm đã lưu (1)');
  await clickText(`Bỏ lưu ${STOREFRONT_PRODUCT.name}`); await clickText('Sản phẩm đã lưu (0)');
  await has('Chưa có sản phẩm đã lưu'); await clickText('Sản phẩm đã lưu (0)');
  checks.push('Search (case and diacritics), saved filters and Store-local category');

  // 4b. Loading is followed by empty, error, retry and partial-failure states.
  state.stores = json([]);
  await openHome();
  await has('Chưa có cửa hàng đang hoạt động.'); await has('Chưa có sản phẩm để hiển thị');
  assert.equal(await page.evaluate('document.querySelectorAll(".customer-recommendations").length'), 0, 'No invented campaign placements');
  state.stores = json({ error: 'down' }, 503);
  await openHome();
  await has('Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.');
  assert.equal(await page.evaluate('!document.querySelector(".home-store-card")'), true);
  state.stores = null;
  await clickText('Thử lại'); await until('!!document.querySelector(".home-store-card")', 'retry recovers');
  state.productsStatus = 500;
  await openHome();
  await has('Một số nội dung cửa hàng chưa tải được.');
  await until('!!document.querySelector(".home-store-card")', 'Store card despite product failure');
  state.productsStatus = 200;
  checks.push('Empty, error + retry and partial-failure states');

  // 4c. Bundles come from the BUNDLE placements of the Store homepage and open their Store.
  state.bundle = true;
  await openHome();
  await until('!!document.querySelector("#fm-recommendations .customer-placement-bundle")', 'bundle card');
  const bundleText = await page.evaluate('document.querySelector("#fm-recommendations").innerText');
  for (const expected of ['Gói sản phẩm', STOREFRONT_PRODUCT.name, 'Fixture granola', 'Fixture Store', 'Hết hàng', 'Chỉ thêm sản phẩm còn hàng.']) assert.ok(bundleText.includes(expected), 'Bundle card shows ' + expected);
  await clickText('Xem gói tại cửa hàng');
  await until(`location.pathname + location.search === "/storefront?store=${STOREFRONT_SLUG}"`, 'bundle opens its Store');
  await until('[...document.querySelectorAll("button")].some(b=>b.innerText.includes("Thêm gói vào giỏ"))', 'bundle add stays on the Store page');
  await until("document.querySelector('#shop-products select option[value=\"8\"]')?.textContent==='Pantry'", 'category from a later catalog page during an active campaign');
  state.bundle = false;
  checks.push('Bundles open in their Store; campaign Store categories include unplaced products from later catalog pages');

  // Complete layouts: >6 Stores, >4 bundles, empty blocks and every banner product.
  state.allZones = true; state.extraStores = true;
  await openHome();
  await until('document.querySelectorAll(".customer-recommendations").length === 2', 'layouts include the eighth Store');
  const projection = await page.evaluate(`(()=>{const root=document.querySelector('.customer-recommendations[data-store="${STOREFRONT_SLUG}"]');return [...root.querySelectorAll('[data-zone]')].map(zone=>({name:zone.dataset.zone,blocks:[...zone.querySelectorAll('[data-placement]')].map(block=>({type:block.dataset.type,no:Number(block.dataset.placement),position:Number(block.dataset.position),ids:[...block.querySelectorAll('[data-product-id]')].map(p=>Number(p.dataset.productId))}))}));})()`);
  assert.deepEqual(projection, allZoneFixtures().map(zone => ({ name: zone.name, blocks: zone.placements.map(p => ({ type: p.type, no: p.blockNo, position: p.startPosition, ids: p.products.map(p => p.productId) })) })), 'Every zone/block/product follows server order');
  assert.equal(await page.evaluate('document.querySelectorAll("[data-store=extra-6] .customer-placement-bundle").length'), 6, 'No four-bundle or six-Store cutoff');
  await has('Gói tạm hết hàng.');
  await page.evaluate("document.querySelector('#fm-recommendations').scrollIntoView()");
  await saveEvidence('after-clean-recommendations');
  await page.evaluate(`document.querySelector('.customer-recommendations[data-store="${STOREFRONT_SLUG}"] .customer-banner-image').click()`);
  await until('location.pathname === "/product/903"', 'banner detail navigation');
  await openHome(); await until('document.querySelectorAll(".customer-recommendations").length === 2', 'all zones loaded');
  await page.evaluate(`document.querySelector('.customer-recommendations[data-store="${STOREFRONT_SLUG}"] .customer-placement-cross_sell .fm-view-product').click()`);
  await until('location.pathname === "/product/905"', 'cross-sell detail navigation');
  for (const width of [320, 390, 768, 1440]) {
    await openHome(width); await until('document.querySelectorAll(".customer-recommendations").length === 2', 'all zones at ' + width);
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Complete layouts fit ${width}px`);
    if (width === 390) {
      await page.evaluate("document.querySelector('.customer-placement-bundle').scrollIntoView()");
      await saveEvidence('after-clean-bundle-mobile');
    }
  }
  state.extraStores = false;
  await page.call('Page.navigate', { url: origin + `/storefront?store=${STOREFRONT_SLUG}` });
  await until('document.querySelectorAll(".customer-placement-bundle").length === 6', 'all Store bundle blocks');
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('.customer-placement-bundle')].map(block=>({no:Number(block.dataset.placement),disabled:block.querySelector('.customer-bundle-footer button').disabled}))`), Array.from({length:6},(_,i)=>({no:i+1,disabled:[1,2,3].includes(i)})), 'Out-of-stock, empty and missing-key blocks stay visible with disabled actions');
  assert.equal(await page.evaluate(`!![...document.querySelectorAll('[data-type=FBT] button,[data-type=CROSS_SELL] button')].find(b=>b.innerText.includes('Thêm gói'))`), false, 'FBT/CROSS_SELL never use whole-bundle API');
  state.allZones = false; state.homeStatus = 503;
  await openHome(); await has('Một số nội dung cửa hàng chưa tải được.');
  await hasNot('Private layout capacity');
  assert.equal(await page.evaluate('document.querySelectorAll(".customer-recommendations").length'), 0, 'No catalogue substituted as campaign recommendations');
  state.homeStatus = 200; await clickText('Thử lại'); await has('Cửa hàng chưa có đề xuất đang hiển thị.');
  checks.push('All four zones, eighth Store, six bundles, empty/missing-key blocks, banner/cross-sell detail links, 503 recovery, 320/390/768/1440px');

  // A campaign changes while the shopper remains on the page: manual refresh and
  // tab return must re-read F09 and discard the previous campaign projection.
  state.allZones = true;
  await clickText('Cập nhật');
  await until('document.querySelectorAll(".customer-recommendations").length === 1', 'manual refresh loads the new campaign');
  await until(`!document.querySelector('button[aria-label="Cập nhật sản phẩm và đề xuất"]').disabled`, 'manual refresh completes');
  await sleep(1100);
  state.allZones = false;
  const readsBeforeReturn = calls.filter(call => call.path === '/api/storefront/stores').length;
  await page.evaluate("window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange'))");
  await until('document.querySelectorAll(".customer-recommendations").length === 0', 'tab return removes the ended campaign');
  await has('Cửa hàng chưa có đề xuất đang hiển thị.');
  assert.equal(calls.filter(call => call.path === '/api/storefront/stores').length, readsBeforeReturn + 1, 'focus and visibility events trigger one reload');
  checks.push('Manual refresh loads a changed campaign; returning to the tab removes an ended campaign without duplicate reads');
  state.placements = true;
  const startFeatured = calls.length;
  await openHome();
  const featuredLink = '#fm-featured h3 a';
  const featuredPath = `/product/${FEATURED_PRODUCT_ID}?store=${STOREFRONT_SLUG}`;
  await until(`document.querySelector('${featuredLink}')?.textContent==='Bánh mì nguyên cám'`, 'featured product from BANNER');
  assert.equal(await page.evaluate("document.querySelector('#fm-featured h2').textContent"), 'Sản phẩm nổi bật');
  assert.equal(await page.evaluate("document.querySelectorAll('#fm-featured .fm-product').length"), 1);
  assert.equal(await page.evaluate(`document.querySelector('${featuredLink}').getAttribute('href')`), featuredPath);
  assert.equal(calls.slice(startFeatured).filter(call => call.path === `/api/storefront/${STOREFRONT_SLUG}/home`).length, 1, 'Featured reuses the existing Store home read');
  await page.evaluate("document.querySelector('#fm-featured').scrollIntoView()");
  await until("document.querySelector('#fm-featured img')?.naturalWidth > 0", 'featured image decoded');
  await saveEvidence('homepage-featured');
  await page.evaluate(`document.querySelector('${featuredLink}').click()`);
  await until(`location.pathname + location.search === ${JSON.stringify(featuredPath)} && document.querySelector('main h1')?.textContent==='Bánh mì nguyên cám'`, 'featured opens the product in its Store');
  await openHome(390);
  await until("!!document.querySelector('#fm-featured img')", 'featured on mobile');
  await page.evaluate("document.querySelector('#fm-featured').scrollIntoView()");
  await until("document.querySelector('#fm-featured img')?.naturalWidth > 0", 'mobile featured image decoded');
  assert.ok(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'));
  await saveEvidence('homepage-featured-mobile');
  state.placements = false;
  checks.push('BANNER-only featured section, reused Store home read, localized heading and Store-scoped product link');

  // 4d. Cold-start highlights: three sections above the catalogue, a product only in the first section it belongs to.
  state.highlights = true;
  await openHome();
  await until('!!document.querySelector("#fm-highlights")', 'cold-start highlights on the home');
  const section = key => `[...document.querySelectorAll('#fm-highlights [data-highlight="${key}"] h3 button')].map(a => a.textContent)`;
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#fm-highlights h2')].map(h => h.textContent)"), ['Ưu tiên bán hôm nay', 'Theo mùa', 'Sản phẩm mới']);
  assert.deepEqual(await page.evaluate(section('PUSH_PRIORITY')), ['Bánh mì nguyên cám', 'Fixture oat milk']);
  assert.deepEqual(await page.evaluate(section('SEASONAL')), ['Mật ong nguyên chất']);
  assert.deepEqual(await page.evaluate(section('NEW_ARRIVALS')), ['Dâu tươi', 'Cà phê rang xay']);
  assert.equal(await page.evaluate("document.querySelector('#fm-highlights').compareDocumentPosition(document.querySelector('#fm-products')) & 4"), 4, 'highlights come before the catalogue');
  assert.equal(/giảm giá|khuyến mãi|%/i.test(await page.evaluate("document.querySelector('#fm-highlights').innerText")), false, 'no discount labels');
  await page.evaluate("document.querySelector('#fm-highlights').scrollIntoView()");
  await until("[...document.querySelectorAll('#fm-highlights img')].every(img => img.naturalWidth > 0)", 'highlight images decoded');
  await saveEvidence('homepage-highlights');
  await page.evaluate('document.querySelector("#fm-highlights [data-highlight=SEASONAL] h3 button").click()');
  await until(`location.pathname + location.search === "/product/511?store=${STOREFRONT_SLUG}"`, 'a highlight card opens the product in its Store');
  await openHome(); await until('!!document.querySelector(".home-store-card")', 'home again');
  await page.evaluate('document.querySelector(".home-store-card").click()');
  await until(`location.pathname + location.search === "/storefront?store=${STOREFRONT_SLUG}"`, 'Store page');
  await until('!!document.querySelector("#shop-highlights")', 'cold-start highlights on the Store page');
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#shop-highlights h2')].map(h => h.textContent)"), ['Ưu tiên bán hôm nay', 'Theo mùa', 'Sản phẩm mới']);
  assert.equal(await page.evaluate("document.querySelector('#shop-highlights').compareDocumentPosition(document.querySelector('#shop-products')) & 4"), 4, 'Store highlights come before the catalogue');
  assert.equal(await page.evaluate("document.querySelectorAll('#shop-highlights .fm-product').length"), 5, 'five distinct products in the three sections');
  await page.evaluate("document.querySelector('#shop-highlights').scrollIntoView()");
  await until("[...document.querySelectorAll('#shop-highlights img')].every(img => img.naturalWidth > 0)", 'Store highlight images decoded');
  await saveEvidence('store-highlights');
  state.highlights = false;
  await openHome(); await until('!!document.querySelector(".home-store-card")', 'home without highlights');
  assert.equal(await page.evaluate('!document.querySelector("#fm-highlights,#shop-highlights")'), true, 'a home without the highlights field shows no section (missing means [])');
  checks.push('Cold-start highlights: three sections above the catalogue on the home and the Store page, first-section deduplication, no discount labels, none when the field is missing');

  // 5a. A narrow screen has no horizontal overflow.
  await openHome(390);
  await until('!!document.querySelector(".home-store-card")', 'mobile home');
  const overflow = await page.evaluate('document.documentElement.scrollWidth - window.innerWidth');
  assert.ok(overflow <= 0, 'No horizontal overflow at 390 px: ' + overflow);
  await clickText('Mở menu'); await until('document.querySelector(".customer-navigation").getClientRects().length > 0', 'mobile menu');
  checks.push('390 px width: no horizontal overflow, menu opens');

  // 5b. A signed-in End-Customer stays on the home; the join banner is gone.
  await openHome();
  await signOutLocally();
  await openHome();
  await clickText('Đăng nhập');
  await until('location.pathname === "/login"', 'login page');
  assert.equal(await where(), '/login', 'Login from the home has no Store to return to');
  await signInThroughForm('END_CUSTOMER');
  await until('location.pathname === "/customer-home" && !!document.querySelector(".home-store-card")', 'End-Customer lands on /customer-home');
  assert.equal(await page.evaluate('!document.querySelector("#fm-join")'), true, 'Join banner hidden when signed in');
  await hasNot('Tạo tài khoản');
  assert.equal(await page.evaluate("[...document.querySelectorAll('.fm-header button')].some(b=>b.innerText.trim()==='Đăng nhập')"), false);
  checks.push('End-Customer signs in from the home and lands on /customer-home');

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
