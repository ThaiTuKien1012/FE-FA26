// Run with Vite serving locally: node --import tsx tests/customer-placements.browser.mjs
// Owner-selected recommendation placements on the customer pages, at 390 px and 1440 px, with and without
// anchorProductId (BE DEC-20261130-05; an older backend omits the field):
//   The Store's home (/storefront?store= now redirects to it): "Featured products" (BANNER) and "Combos"
//   (BUNDLE cards, whole-bundle add, link to combo detail);
//   Product page: "Frequently Bought Together" (FBT, one add per item, no add-all), "You May Also Like" (anchor first,
//   containment fallback), "Related Bundles";
//   Cart: "You May Also Need" (cross-sell of cart products) and one compact FBT suggestion, after the summary on mobile.
// All API traffic is intercepted with fixtures; any other request fails the test. Optional PASPM_PLACEMENT_EVIDENCE=<dir> saves screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { RECO_PRODUCTS as P, recoProducts, recoStorefrontFixture, STOREFRONT_SLUG, STOREFRONT_STORE } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const evidence = process.env.PASPM_PLACEMENT_EVIDENCE || null;
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-placements-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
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
    return new Promise((done, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
      this.pending.set(id, { resolve: result => { clearTimeout(timer); done(result); }, reject: error => { clearTimeout(timer); reject(error); } });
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
const calls = [], interactions = [], unexpected = [], errors = [], checks = [];
const state = { role: 'END_CUSTOMER', anchors: true, conflictNext: false, homepageBundles: true, storeBundles: false, track: false, trackingFailure: false };
const products = new Map(recoProducts(origin).map(item => [item.productId, item]));
let cart = { version: 0, items: [] };
const cartBody = () => ({
  cartId: cart.version ? 41 : null, store: STOREFRONT_STORE, version: cart.version, currency: 'VND', updatedAt: null,
  items: cart.items, subtotal: cart.items.reduce((sum, line) => sum + line.lineTotal, 0),
});
const line = (productId, quantity, addedFromBundle = false) => {
  const item = products.get(productId);
  return { itemId: 900 + productId, productId, name: item.name, imageUrl: item.imageUrl, unit: item.unit, quantity,
    unitPrice: item.sellingPrice, lineTotal: item.sellingPrice * quantity, state: 'AVAILABLE', addedFromBundle };
};
const addLine = (productId, quantity, fromBundle = false) => {
  const current = cart.items.find(item => item.productId === productId);
  cart.items = current ? cart.items.map(item => item.productId === productId ? line(productId, item.quantity + quantity, item.addedFromBundle) : item)
    : [...cart.items, line(productId, quantity, fromBundle)];
};

async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)})`, text);
const q = selector => JSON.stringify(selector);
const texts = selector => page.evaluate(`[...document.querySelectorAll(${q(selector)})].map(e=>e.textContent.trim())`);
const buttonByLabel = label => `[...document.querySelectorAll("button")].find(b=>(b.innerText.trim()===${JSON.stringify(label)}||b.getAttribute("aria-label")===${JSON.stringify(label)})&&!b.disabled)`;
async function clickButton(label, scope = 'document') {
  const find = `[...${scope}.querySelectorAll("button")].find(b=>(b.innerText.trim()===${JSON.stringify(label)}||b.getAttribute("aria-label")===${JSON.stringify(label)})&&!b.disabled)`;
  await until(`!!(${find})`, 'button ' + label);
  await page.evaluate(`(${find}).click()`);
}
async function setValue(id, value) {
  await page.evaluate('(()=>{const e=document.getElementById(' + JSON.stringify(id) + ');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,' + JSON.stringify(value) + ');e.dispatchEvent(new Event("input",{bubbles:true}));})()');
}
async function go(path) {
  await page.call('Page.navigate', { url: origin + path });
  await until(`location.pathname + location.search === ${JSON.stringify(path)} || location.pathname === "/login"`, 'page ' + path);
}
async function signIn(path) {
  await page.evaluate('localStorage.clear();sessionStorage.clear()');
  await page.call('Network.clearBrowserCookies');
  const query = new URLSearchParams({ returnStore: STOREFRONT_SLUG });
  if (path.startsWith('/customer-home')) query.set('returnHome', '1');
  const product = /^\/product\/(\d+)/.exec(path)?.[1];
  if (product) query.set('returnProduct', product);
  if (path.startsWith('/cart')) query.set('returnCart', '1');
  await go('/login?' + query);
  await until('!!document.querySelector("#identifier")', 'Sign-in form');
  await setValue('identifier', 'fixture@example.invalid'); await setValue('passcode', 'Fixture-password-2026!');
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
  await until(`location.pathname + location.search === ${JSON.stringify(path)}`, 'signed in on ' + path);
}
async function viewport(width) {
  await page.call('Emulation.setDeviceMetricsOverride', { width, height: width < 768 ? 844 : 1000, deviceScaleFactor: 1, mobile: width < 768 });
  await sleep(150);
}
async function shot(name) {
  if (!evidence) return;
  const metrics = await page.call('Page.getLayoutMetrics');
  const height = Math.min(Math.ceil(metrics.cssContentSize.height), 9000);
  const width = Math.ceil(metrics.cssLayoutViewport.clientWidth);
  const image = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
  writeFileSync(join(evidence, name + '.png'), Buffer.from(image.data, 'base64'));
}
/** Screenshot clipped to the union of the matched modules (readable evidence at full width). */
async function moduleShot(name, selector) {
  if (!evidence) return;
  const box = await page.evaluate(`(()=>{const r=[...document.querySelectorAll(${q(selector)})].map(e=>e.getBoundingClientRect()).filter(b=>b.height);if(!r.length)return null;const top=Math.min(...r.map(b=>b.top))+scrollY,bottom=Math.max(...r.map(b=>b.bottom))+scrollY;return {y:Math.max(0,top-12),height:bottom-top+24,width:document.documentElement.clientWidth}})()`);
  if (!box) return;
  const image = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: box.y, width: box.width, height: Math.min(box.height, 4000), scale: 1 } });
  writeFileSync(join(evidence, name + '.png'), Buffer.from(image.data, 'base64'));
}
// Shared checks for every module at every width: no page overflow, 44 px targets, honest copy and whole-đồng prices.
async function moduleChecks(selector, label) {
  assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, label + ': no horizontal page overflow');
  const small = await page.evaluate(`[...document.querySelectorAll(${q(selector)})].flatMap(root=>[...root.querySelectorAll('button,a.customer-reco-primary,a.customer-reco-secondary,a.customer-reco-link,.customer-combo-card-items a')]).filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return [e.textContent.trim(),Math.round(r.width),Math.round(r.height)]}).filter(([,w,h])=>w<44||h<44)`);
  assert.deepEqual(small, [], label + ': actions are at least 44 × 44 px');
  const shown = await page.evaluate(`[...document.querySelectorAll(${q(selector)})].map(e=>e.innerText).join('\\n')`);
  assert.ok(shown.length > 0, label + ' is shown');
  // The one approved claim is the offer label worked out from the two prices of the API (PO decision 29/12/2026).
  const tags = await page.evaluate(`[...document.querySelectorAll(${q(selector)})].flatMap(root=>[...root.querySelectorAll('.customer-card-tag')].map(e=>e.textContent))`);
  for (const tag of tags) assert.match(tag, /^-(\d+%|\d{1,3}(\.\d{3})*\s₫)$/, label + ' offer label: ' + tag);
  const text = tags.reduce((rest, tag) => rest.replace(tag, ''), shown);
  for (const banned of [/%/, /\b(savings|best seller|original price)\b/i, /giảm/i, /tiết kiệm/i, /khuyến mãi/i, /bán chạy/i, /phổ biến/i, /dành riêng cho bạn/i, /giá gốc/i])
    assert.doesNotMatch(text, banned, label + ' makes no invented price or popularity claim');
  for (const price of text.match(/[\d.]+ ₫/g) ?? []) assert.match(price, /^\d{1,3}(\.\d{3})* ₫$/, label + ' shows whole đồng: ' + price);
}

async function comboCardChecks(width, label) {
  await moduleChecks('[data-module=BANNER],[data-module=BUNDLE]', label);
  assert.equal(await page.evaluate("document.querySelectorAll('.freshora-combo-intro, .customer-combo-card-store, .freshora-benefits').length"), 0, 'no old banner, repeated store or benefit panels');
  assert.ok(await page.evaluate(`[...document.querySelectorAll('#fm-bundles [data-combo]')].every(card => {
    const probe = document.createElement('i');
    probe.style.backgroundColor = 'var(--shop-tint)';
    card.append(probe);
    const match = getComputedStyle(card).backgroundColor === getComputedStyle(probe).backgroundColor;
    probe.remove();
    return match;
  })`), 'industry tint on every combo');
  const geometry = await page.evaluate(`[...document.querySelectorAll('#fm-bundles [data-combo]')].map(card => {
    const box = element => element.getBoundingClientRect();
    const body = card.querySelector('.customer-combo-card-body');
    const style = getComputedStyle(body);
    const primary = box(card.querySelector('.customer-reco-primary'));
    const secondary = box(card.querySelector('.customer-reco-secondary'));
    const title = body.querySelector('h3');
    return {
      top: box(card).top,
      left: box(card).left,
      height: box(card).height,
      padding: parseFloat(style.paddingTop),
      gap: parseFloat(getComputedStyle(card.parentElement).columnGap),
      titleFits: title.scrollWidth <= title.clientWidth && title.scrollHeight <= title.clientHeight + 1,
      stackedActions: primary.bottom <= secondary.top && secondary.bottom <= box(card).bottom
        && primary.right <= box(card).right && secondary.right <= box(card).right,
      footerTop: primary.top,
      rows: [...body.querySelectorAll('.customer-combo-card-items li')].map(row => {
        const thumbnail = box(row.querySelector('.customer-combo-card-photo'));
        const price = row.querySelector('.customer-combo-card-price');
        return { height: box(row).height, thumbnail: thumbnail.width, square: thumbnail.height === thumbnail.width,
          priceFits: price.scrollWidth <= price.clientWidth && box(price).right <= box(row).right };
      }),
    };
  })`);
  assert.equal(new Set(geometry.map(card => card.left)).size, width < 1000 ? 1 : 2, label + ': responsive columns');
  for (const card of geometry) {
    assert.equal(card.padding, 18, label + ': card padding');
    assert.equal(card.gap, 18, label + ': consistent card gaps');
    assert.ok(card.titleFits && card.stackedActions, label + ': whole title shown and actions stacked inside the card');
    for (const row of card.rows) {
      assert.ok(row.height >= 44 && row.height <= 56, label + ': product row');
      assert.ok(row.thumbnail === 44 && row.square && row.priceFits, label + ': square thumbnail and unclipped price');
    }
    assert.ok(geometry.filter(other => other.top === card.top).every(other => other.height === card.height && other.footerTop === card.footerTop), label + ': cards and actions align');
  }
}

async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  const ifMatch = Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'if-match')?.[1];
  const sent = request.postData ? JSON.parse(request.postData) : undefined;
  calls.push({ path: url.pathname, method: request.method, ifMatch, sent });
  let responseCode = 200, body, front;
  const cartPath = `/api/storefront/${STOREFRONT_SLUG}/cart`;
  if (['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: null, status: 'ACTIVE', emailVerified: true };
  else if (state.track && url.pathname === `/api/storefront/${STOREFRONT_SLUG}/interactions` && request.method === 'POST') {
    const auth = Object.entries(request.headers).some(([key]) => key.toLowerCase() === 'authorization');
    const status = state.trackingFailure ? 503 : 204;
    interactions.push({ sent, auth, status });
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: status });
  }
  else if (url.pathname === cartPath && request.method === 'GET') body = cartBody();
  else if (url.pathname.startsWith(cartPath) && request.method !== 'GET') {
    assert.equal(ifMatch, `"${cart.version}"`, 'every cart write sends the last confirmed version');
    if (state.conflictNext) {
      state.conflictNext = false; cart.version++; responseCode = 409; body = { code: 'CART_VERSION_CONFLICT', error: 'Fixture cart changed' };
    } else if (url.pathname === cartPath + '/bundles') {
      assert.deepEqual(Object.keys(sent), ['bundleKey'], 'whole-bundle add sends only the opaque key');
      const combo = { 'reco-combo-1': [P.milk, P.bread], 'reco-combo-2': [P.honey, P.coffee, P.juice], 'reco-combo-3': [P.milk, P.kiwi, P.eggs, P.apple] }[sent.bundleKey];
      assert.ok(combo, 'known bundleKey ' + sent.bundleKey);
      // The bread is out of stock at the moment of the add in this fixture: added 0 (skipped).
      const components = combo.map(id => ({ productId: id, requested: 1, added: id === P.bread || products.get(id).availability !== 'AVAILABLE' ? 0 : 1 }));
      for (const item of components) if (item.added) addLine(item.productId, item.added, true);
      cart.version++; body = { cart: cartBody(), components };
    } else if (url.pathname === cartPath + '/items' && request.method === 'POST') {
      assert.deepEqual(Object.keys(sent).sort(), ['productId', 'quantity']);
      addLine(sent.productId, sent.quantity); cart.version++; body = cartBody();
    } else { unexpected.push(request.method + ' ' + url.pathname); responseCode = 500; body = { error: 'Unexpected cart write' }; }
  }
  else if (front = recoStorefrontFixture(url.pathname, request.method, origin, state.anchors)) {
    responseCode = front.status; body = front.body;
    if ((state.homepageBundles || state.storeBundles) && url.pathname.endsWith('/home')) {
      body.zones.find(zone => zone.name === 'BUNDLE').placements.push(
        { type: 'BUNDLE', blockNo: 3, startPosition: 1, bundleKey: 'reco-combo-3', products: [P.milk, P.kiwi, P.eggs, P.apple].map(id => products.get(id)) },
        { type: 'BUNDLE', blockNo: 4, startPosition: 1, bundleKey: 'reco-combo-4', products: [{ ...products.get(P.honey), imageUrl: null }, ...(state.storeBundles ? [products.get(P.coffee)] : [])] },
      );
    }
    if (state.track && url.pathname.endsWith('/home')) {
      for (const zone of body.zones) for (const placement of zone.placements) {
        placement.interactionKey = `signed-${placement.type}-${placement.blockNo}`;
      }
      for (const type of ['EXPIRY', 'SEASONAL', 'PROMOTION']) {
        body.zones.push({ name: type, placements: [{ type, blockNo: 1, startPosition: 1,
          products: [products.get(P.apple)], interactionKey: `unexpected-${type}` }] });
      }
    }
  }
  else { unexpected.push(request.method + ' ' + url.pathname + url.search); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

const name = id => products.get(id).name;
const writes = () => calls.filter(call => call.path.startsWith(`/api/storefront/${STOREFRONT_SLUG}/cart`) && call.method !== 'GET');
try {
  const pageUrl = await waitForDevToolsPage(profile);
  const ws = new WebSocket(pageUrl);
  await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data => fixture(data).catch(error => { if (!closing && !/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Network.enable');
  await page.call('Network.setCacheDisabled', { cacheDisabled: true });
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await viewport(390);

  const storePath = `/storefront?store=${STOREFRONT_SLUG}`;
  const homePath = `/customer-home?store=${STOREFRONT_SLUG}`;
  const productPath = id => `/product/${id}?store=${STOREFRONT_SLUG}`;

  // Homepage reuses the Store's bundle cards and offers a guest sign-in action.
  await go(homePath);
  await until('document.querySelector("#fm-bundles h2")?.textContent === "Combos"', 'Homepage bundle section');
  const homepageBundle = blockNo => `document.querySelector(${q(`#fm-bundles [data-combo="${blockNo}"]`)})`;
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('#fm-bundles [data-combo]')].map(card=>card.querySelectorAll('li').length)`), [2, 3, 4, 1], 'Homepage shows all public components including a bundle with a hidden product');
  assert.equal(await page.evaluate(`${homepageBundle(1)}.querySelector('.customer-combo-card-items a').getAttribute('href')`), productPath(P.milk), 'Homepage product links retain their Store');
  assert.equal(await page.evaluate(`${homepageBundle(1)}.querySelector('.customer-combo-card-total strong').textContent`), '44.651 ₫', 'Homepage renders the server price for a complete bundle offer with whole VND rounding');
  assert.ok(await page.evaluate(`!!${homepageBundle(4)}.querySelector('.customer-combo-card-photo svg')`), 'missing bundle image shows a placeholder');
  for (const width of [390, 768, 1280, 1440]) {
    await viewport(width);
    await moduleChecks('#fm-bundles', `Homepage bundles ${width}`);
    const geometry = await page.evaluate(`[...document.querySelectorAll('#fm-bundles [data-combo]')].map(card=>{
      const rect=card.getBoundingClientRect();
      const rows=[...card.querySelectorAll('.customer-combo-card-product')];
      return {top:rect.top,height:rect.height,visible:rows.every(row=>row.clientWidth>=row.scrollWidth)};
    })`);
    assert.ok(geometry.every(card => card.visible), 'product names fit their cards');
    assert.ok(geometry.every(card => geometry.filter(other => other.top === card.top).every(other => Math.abs(other.height - card.height) < 1)), 'cards in each row share a height');
    await moduleShot(`homepage-bundles-${width}`, '#fm-bundles');
  }
  await clickButton('Sign in to add combo', homepageBundle(1));
  await until('location.pathname === "/login"', 'Homepage bundle prompts sign in');
  state.homepageBundles = false;
  state.storeBundles = true;

  // 1. Store home as a guest (the old Store page address lands there): featured BANNER products and combo cards.
  await page.call('Page.navigate', { url: origin + storePath });
  await until(`location.pathname + location.search === ${JSON.stringify(homePath)}`, 'the Store page address opens the Store home');
  await until('!!document.querySelector("[data-module=BANNER] [data-product-id]")', 'featured products');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-module=BANNER] [data-product-id]")].map(e=>Number(e.dataset.productId))'), [P.apple, P.iceCream, P.oil, P.kiwi], 'BANNER: response order, deduplicated');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("[data-module=BUNDLE] [data-combo]")].map(e=>Number(e.dataset.combo))'), [1, 2, 3, 4], 'BUNDLE: all four eligible blocks');
  const combo2 = await page.evaluate('document.querySelector("[data-combo=\\"2\\"]").innerText');
  for (const expected of ['2 of 3 in stock', 'Price of available products', '100.000 ₫', 'Out of Stock', 'Sign in to add combo', 'View combo details']) assert.ok(combo2.includes(expected), 'combo card: ' + expected);
  assert.equal(await page.evaluate(`document.querySelector('[data-combo="1"] a.customer-reco-secondary').getAttribute('href')`), `${storePath}&bundle=1`, 'combo links to the existing combo detail page');
  const combo1 = await page.evaluate('document.querySelector("[data-combo=\\"1\\"]").innerText');
  assert.ok(combo1.includes('44.651 ₫'), 'complete bundle displays the server promotion price');
  for (const shown of ['47.001 ₫', '-5%']) assert.ok(combo1.includes(shown), 'bundle offer shows the old price and its label (FR-09.6): ' + shown);
  assert.equal(await page.evaluate('document.querySelector("[data-combo=\\"1\\"] s").textContent'), '47.001 ₫', 'the old price is struck through');
  assert.ok(!/-\d+%/.test(combo2), 'a bundle without an offer shows only what the cart adds');
  for (const width of [390, 768, 1280, 1440]) {
    await viewport(width);
    await moduleShot(`store-guest-bundles-${width}`, '#fm-bundles');
    await comboCardChecks(width, `Guest Store home ${width}`);
    if (width === 390 || width === 1440) {
      await shot(`store-${width}`);
      await moduleShot(`store-modules-${width}`, '[data-module=BANNER],[data-module=BUNDLE]');
    }
  }
  await viewport(390);
  await clickButton('Sign in to add combo', 'document.querySelector("[data-combo=\\"1\\"]")');
  await until('location.pathname === "/login"', 'guest combo add asks to sign in');
  assert.equal(writes().length, 0, 'a guest never writes the cart');
  checks.push('Store home: BANNER featured (order, dedupe), BUNDLE combo cards (2+ products, stock, configured offer and standard totals, detail link), guest add -> sign in; 390/768/1280/1440');

  // 2. Store home as a customer: "Add combo to cart" posts the bundleKey with If-Match and lists the server result.
  await signIn(homePath);
  await until('!!document.querySelector("[data-combo=\\"1\\"]")', 'combos after sign-in');
  for (const width of [390, 768, 1280, 1440]) {
    await viewport(width);
    await comboCardChecks(width, `Signed-in Store home ${width}`);
    await moduleShot(`store-customer-bundles-${width}`, '#fm-bundles');
  }
  await viewport(390);
  await clickButton('Add combo to cart', 'document.querySelector("[data-combo=\\"1\\"]")');
  await until('!!document.querySelector("[data-module=BUNDLE] .customer-bundle-result")', 'bundle result');
  assert.deepEqual(await texts('[data-module=BUNDLE] .customer-bundle-result li'), [`Added: ${name(P.milk)} 1/1`, `Skipped: ${name(P.bread)} 0/1`]);
  assert.deepEqual(writes().map(call => [call.path.split('/').at(-1), call.ifMatch, call.sent]), [['bundles', '"0"', { bundleKey: 'reco-combo-1' }]]);
  await page.evaluate('document.querySelector("[data-module=BUNDLE]").scrollIntoView()');
  await moduleShot('store-combo-added-390', '[data-module=BUNDLE]');
  checks.push('Store page: whole-bundle add sends only bundleKey with If-Match; per-component result names added and skipped items');

  await clickButton('Add combo to cart', `document.querySelector('[data-combo="3"]')`);
  await until(`document.querySelector('#fm-bundles [data-combo="3"] .customer-bundle-result')?.children.length === 4`, 'Store overlapping bundle results');
  assert.deepEqual(writes().map(call => [call.ifMatch, call.sent]), [['"0"', { bundleKey: 'reco-combo-1' }], ['"1"', { bundleKey: 'reco-combo-3' }]]);
  assert.equal(cart.items.find(item => item.productId === P.milk)?.quantity, 2, 'Store overlapping bundles increment the shared product');
  assert.equal(cart.items.find(item => item.productId === P.bread), undefined, 'Store leaves out-of-stock product out of the cart');
  await clickButton('Open cart (5)');
  await until("document.querySelector('dialog[open]')?.innerText.includes('167.001 ₫')", 'Store cart shows the subtotal from actual prices and quantities');
  // The quick cart swaps its lines for "Checking your carts…" for a moment after it opens.
  await until(`!!document.querySelector(${q(`dialog[open] button[aria-label="Increase quantity of ${name(P.milk)}"]`)})`, 'Store cart lines');
  assert.equal(await page.evaluate(`document.querySelector(${q(`dialog[open] button[aria-label="Increase quantity of ${name(P.milk)}"]`)}).previousElementSibling.textContent`), '2', 'Store cart shows the shared product quantity');
  await clickButton('Close cart');
  state.storeBundles = false;
  checks.push('Store page: compact layout for signed-in customers at 390/768/1280/1440, overlapping quantities, current-price total and partial add');

  // Add two overlapping bundles from the Homepage with the same Store cart version.
  cart = { version: 0, items: [] };
  state.homepageBundles = true;
  const beforeHomeAdds = writes().length;
  // The fixture cart was emptied, so the page is opened again to read it.
  await signIn(homePath);
  await until(`!!(${homepageBundle(3)})`, 'Homepage reopens with active bundle data');
  await clickButton('Add combo to cart', homepageBundle(1));
  await until(`!!${homepageBundle(1)}.querySelector('.customer-bundle-result')`, 'Homepage partial add results');
  assert.deepEqual(await texts('#fm-bundles [data-combo="1"] .customer-bundle-result li'), [`Added: ${name(P.milk)} 1/1`, `Skipped: ${name(P.bread)} 0/1`]);
  await clickButton('Add combo to cart', homepageBundle(3));
  await until(`!!${homepageBundle(3)}.querySelector('.customer-bundle-result')`, 'Homepage second bundle results');
  assert.deepEqual(writes().slice(beforeHomeAdds).map(call => [call.ifMatch, call.sent]), [['"0"', { bundleKey: 'reco-combo-1' }], ['"1"', { bundleKey: 'reco-combo-3' }]]);
  assert.equal(cart.items.find(item => item.productId === P.milk)?.quantity, 2, 'overlapping bundles add the shared product twice');
  state.homepageBundles = false;
  checks.push('Homepage bundles: 390/768/1280/1440, 2/3/4 products and one visible product, guest sign-in, partial add, overlapping quantities and If-Match');

  // 3. Product page with anchors: FBT (individual adds, no add-all), anchor-first cross-sell, related combo.
  // A full page load drops the fixture session (no refresh cookie), so every signed-in page is opened through sign-in.
  await signIn(productPath(P.milk));
  await until('!!document.querySelector("#product-cross-sell-title")', 'cross-sell section');
  const links = selector => page.evaluate(`[...document.querySelectorAll(${q(selector + ' h3 a')})].map(a=>a.textContent)`);
  const fbt = 'section[aria-labelledby="product-fbt-title"]', crossSell = 'section[aria-labelledby="product-cross-sell-title"]';
  assert.deepEqual(await links(fbt), [name(P.kiwi), name(P.juice)], 'FBT: other products of the FBT blocks containing this product');
  assert.deepEqual(await links(crossSell), [name(P.honey), name(P.eggs)], 'CROSS_SELL: only blocks anchored on this product');
  assert.equal(await page.evaluate(`document.querySelectorAll(${q(fbt + ' button[aria-label^="Add "]')}).length`), 2, 'one add button per FBT item');
  assert.equal(await page.evaluate(`document.querySelector(${q(fbt + ` button[aria-label="Add ${name(P.juice)} to cart"]`)}).disabled`), true, 'out-of-stock FBT item cannot be added');
  assert.equal(await page.evaluate(`[...document.querySelectorAll(${q(fbt + ' button')})].some(b=>/all products|add selected|whole group/i.test(b.textContent))`), false, 'no FBT add-all');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("section[aria-labelledby=product-combos-title] [data-combo]")].map(e=>Number(e.dataset.combo))'), [1], 'related combo: BUNDLE blocks containing this product');
  for (const width of [390, 1440]) {
    await viewport(width);
    await moduleChecks(`${fbt},${crossSell},section[aria-labelledby=product-combos-title]`, `Product page ${width}`);
    await shot(`product-anchor-${width}`);
    await moduleShot(`product-modules-${width}`, `${fbt},${crossSell},section[aria-labelledby=product-combos-title]`);
  }
  await viewport(390);
  await clickButton(`Add ${name(P.kiwi)} to cart`);
  await until(`${q(fbt)} && document.querySelector(${q(fbt)}).innerText.includes('Cart updated.')`, 'FBT item added');
  assert.deepEqual(writes().at(-1).sent, { productId: P.kiwi, quantity: 1 });
  await clickButton('Add combo to cart', 'document.querySelector("section[aria-labelledby=product-combos-title]")');
  await until('!!document.querySelector("section[aria-labelledby=product-combos-title] .customer-bundle-result")', 'product page bundle result');
  assert.deepEqual(writes().at(-1).sent, { bundleKey: 'reco-combo-1' });
  checks.push('Product page (anchors): FBT one add per item and no add-all, CROSS_SELL anchored on the product only, related combo add with result; 390/1440');

  // 4. Product page without anchorProductId (older backend): cross-sell falls back to "the block contains the product".
  state.anchors = false;
  await go(productPath(P.milk));
  await until('!!document.querySelector("#product-cross-sell-title")', 'fallback cross-sell');
  assert.deepEqual(await links(crossSell), [name(P.honey), name(P.eggs), name(P.coffee), name(P.apple)], 'fallback: every CROSS_SELL block containing the product');
  await go(productPath(P.oil));
  await until('!!document.querySelector("#product-cross-sell-title")', 'fallback cross-sell for an unanchored block');
  assert.deepEqual(await links(crossSell), [name(P.iceCream)]);
  await shot('product-fallback-390');
  state.anchors = true;
  await go(productPath(P.oil));
  await until('!!document.querySelector("#product-cross-sell-title")', 'null anchor behaves like an absent one');
  assert.deepEqual(await links(crossSell), [name(P.iceCream)]);
  await go(productPath(P.apple));
  await until("!document.body.innerText.includes('Loading product suggestions…') && !!document.querySelector('h1')", 'apple page loaded');
  assert.equal(await page.evaluate('!document.querySelector("#product-cross-sell-title")'), true, 'contained in a block anchored on another product: no cross-sell');
  checks.push('Product page: absent and null anchors fall back to containment; an anchored block is shown only on its anchor');

  // 5. Cart: cross-sell of the cart products and one compact FBT suggestion; adds keep If-Match and 409 handling.
  cart = { version: 3, items: [line(P.milk, 1, true)] };
  await signIn(`/cart?store=${STOREFRONT_SLUG}`);
  await until('!!document.querySelector("[data-module=CART_SUGGESTIONS] [data-product-id]")', 'cart suggestions');
  const railIds = () => page.evaluate('[...document.querySelectorAll(".customer-suggestion-rail [data-product-id]")].map(e=>Number(e.dataset.productId))');
  assert.deepEqual(await railIds(), [P.honey, P.eggs], 'cart cross-sell: anchored on a cart product, not in the cart');
  assert.equal(await page.evaluate('document.querySelector("#cart-fbt-title").textContent'), `Frequently Bought Together with ${name(P.milk)}`);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".customer-cart-fbt [data-product-id]")].map(e=>Number(e.dataset.productId))'), [P.kiwi], 'one compact FBT suggestion');
  for (const width of [390, 1440]) {
    await viewport(width);
    await moduleChecks('[data-module=CART_SUGGESTIONS]', `Cart ${width}`);
    const box = await page.evaluate('(()=>{const s=document.querySelector(".customer-cart-summary").getBoundingClientRect(),r=document.querySelector("[data-module=CART_SUGGESTIONS]").getBoundingClientRect(),l=document.querySelector("[aria-label=\\"Items in your cart\\"]").getBoundingClientRect();return {s:[s.left,s.top,s.bottom],r:[r.left,r.top,r.right],l:[l.left,l.top,l.bottom]}})()');
    if (width === 390) assert.ok(box.r[1] >= box.s[2], 'mobile: suggestions come after the summary, never between the lines and the summary');
    else { assert.ok(box.r[2] <= box.s[0] + 1, 'desktop: suggestions stay in the left column'); assert.ok(box.r[1] >= box.l[2], 'desktop: suggestions under the cart lines'); }
    await shot(`cart-${width}`);
    await moduleShot(`cart-modules-${width}`, '.customer-cart-layout');
  }
  await viewport(390);
  state.conflictNext = true;
  const before = writes().length;
  await clickButton(`Add ${name(P.honey)} to cart`);
  await has('The cart changed');
  await until(`!!(${buttonByLabel(`Add ${name(P.honey)} to cart`)})`, 'cart reloaded after the conflict');
  assert.equal(writes().length, before + 1, '409 is not replayed');
  assert.equal(calls.at(-1).method, 'GET', 'the cart is reloaded after a 409');
  await clickButton(`Add ${name(P.honey)} to cart`);
  await until(`!document.querySelector('.customer-suggestion-rail [data-product-id="${P.honey}"]')`, 'added product leaves the rail');
  assert.deepEqual(writes().at(-1).sent, { productId: P.honey, quantity: 1 });
  assert.equal(writes().at(-1).ifMatch, `"${cart.version - 1}"`);
  assert.deepEqual(await railIds(), [P.eggs]);
  checks.push('Cart: cross-sell of cart products excluding them, one FBT suggestion, after the summary on mobile and in the left column on desktop; 409 reloads without replay; 390/1440');

  state.anchors = false;
  await signIn(`/cart?store=${STOREFRONT_SLUG}`);
  await until('!!document.querySelector(".customer-suggestion-rail [data-product-id]")', 'fallback cart suggestions');
  assert.deepEqual(await railIds(), [P.eggs, P.coffee, P.apple], 'fallback: CROSS_SELL blocks containing a cart product');
  // The apple is only in a CROSS_SELL block anchored on the coffee and in no FBT block: nothing to suggest.
  state.anchors = true;
  cart = { version: cart.version, items: [line(P.apple, 1)] };
  await signIn(`/cart?store=${STOREFRONT_SLUG}`);
  await has('Shopping cart');
  await until("document.querySelector('.customer-cart-subtotal')?.textContent !== 'Loading…'", 'cart loaded');
  await sleep(300);
  assert.equal(await page.evaluate('!document.querySelector("[data-module=CART_SUGGESTIONS]")'), true, 'no module without related data');
  state.anchors = true;
  checks.push('Cart: absent anchors fall back to containment; no module without data');

  // Phase 4 handler coverage uses signed context fixtures and controls the delivery outcome.
  state.track = true;
  state.anchors = false;
  const click = async selector => {
    await until(`!!document.querySelector(${q(selector)})`, selector);
    await page.evaluate(`document.querySelector(${q(selector)}).click()`);
  };
  const expectInteraction = async (action, eventType, interactionKey, productId, auth = true, attempts = 1) => {
    const first = interactions.length;
    await action();
    const deadline = Date.now() + 4000;
    while (interactions.length < first + attempts && Date.now() < deadline) await sleep(25);
    await sleep(175);
    const rows = interactions.slice(first);
    assert.equal(rows.length, attempts, 'one event per actual click (retries may repeat its transport)');
    const interactionId = rows[0].sent.interactionId;
    assert.match(interactionId, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    for (const row of rows) {
      assert.deepEqual(row.sent, { interactionId, eventType, interactionKey, ...(productId === undefined ? {} : { productId }) });
      assert.equal(row.auth, auth);
    }
    return interactionId;
  };
  await signIn(homePath);
  await until('!!document.querySelector("[data-module=BANNER] h3 button")', 'store loaded without recording events');
  await sleep(175);
  assert.equal(interactions.length, 0);
  const banner = await expectInteraction(() => click('[data-module=BANNER] h3 button'), 'CLICK', 'signed-BANNER-1', P.apple);
  await until(`location.pathname === "/product/${P.apple}"`, 'banner click navigates');
  await go(homePath);
  const writesBeforeGuestClick = writes().length;
  await expectInteraction(() => click('#fm-bundles [data-combo="1"] .customer-reco-primary'),
    'ADD_TO_CART_CLICK', 'signed-BUNDLE-1', undefined, false);
  await until('location.pathname === "/login"', 'guest tracked add still asks to sign in');
  assert.equal(writes().length, writesBeforeGuestClick);

  await signIn(homePath);
  await expectInteraction(() => click('#fm-bundles [data-combo="1"] .customer-reco-secondary'), 'CLICK', 'signed-BUNDLE-1');
  await until('!!document.querySelector(".customer-combo-add")', 'bundle details accessible');
  state.trackingFailure = true;
  const writesBeforeGroup = writes().length;
  await expectInteraction(() => clickButton('Add combo to cart', 'document.querySelector(".customer-combo-info")'),
    'ADD_TO_CART_CLICK', 'signed-BUNDLE-1', undefined, true, 2);
  assert.equal(writes().length, writesBeforeGroup + 1, 'two failed tracking deliveries leave the bundle write independent');
  await until('!!document.querySelector(".customer-combo-notice .customer-combo-notice-products")', 'failed tracking does not block bundle cart results');
  state.trackingFailure = false;

  await signIn(productPath(P.milk));
  const crossSellClick = await expectInteraction(() => click(`${crossSell} [data-product-id="${P.apple}"] h3 a`),
    'CLICK', 'signed-CROSS_SELL-2', P.apple);
  assert.notEqual(crossSellClick, banner, 'a reused Product has a different event ID and signed block context');
  await until(`location.pathname === "/product/${P.apple}"`, 'cross-sell click navigates');
  await signIn(productPath(P.milk));
  state.trackingFailure = true;
  await expectInteraction(() => click(`${fbt} [data-product-id="${P.kiwi}"] h3 a`), 'CLICK', 'signed-FBT-1', P.kiwi, true, 2);
  await until(`location.pathname === "/product/${P.kiwi}"`, 'failed tracking does not block Product Detail navigation');
  state.trackingFailure = false;

  await signIn(productPath(P.milk));
  state.conflictNext = true;
  await expectInteraction(() => clickButton(`Add ${name(P.honey)} to cart`), 'ADD_TO_CART_CLICK', 'signed-CROSS_SELL-1', P.honey);
  await has('The cart changed');
  await until(`!!(${buttonByLabel(`Add ${name(P.honey)} to cart`)})`, 'cart usable after rejected mutation');

  const beforeUntracked = interactions.length;
  for (const section of ['Enjoy soon', 'In season', 'Product Promotions']) {
    await go(homePath);
    await click(`section[aria-label="${section}"] .fm-view-product, section[aria-label="${section}"] .fm-picture-button`);
    await until(`location.pathname === "/product/${P.apple}"`, section);
  }
  await go(homePath);
  await click('#fm-products .fm-picture-button');
  await until('location.pathname.startsWith("/product/")', 'catalog Product navigation');
  await sleep(175);
  assert.equal(interactions.length, beforeUntracked, 'reloads, operational sections and Catalog create no events');
  checks.push('Phase 4: actual signed-in and guest handlers, one group intent, reused Product context, stable retry ID, independent cart and navigation, no implicit or unsupported events');

  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0, evidence }, null, 2));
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
  if (dirname(target) === base && basename(target).startsWith('paspm-customer-placements-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
