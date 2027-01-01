// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN), CUSTOMER_TEST_CHROME set to Chrome's executable, and `node --import tsx`.
// The home of one Store: only that Store is read, long sections open in place, the product list has page numbers.
// `--sections`, `--pages` and `--loading` run one part. PASPM_HOME_PICTURES=<folder> also saves pictures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { messages } from '../src/i18n/messages.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const pictures = process.env.PASPM_HOME_PICTURES;
const only = process.argv.slice(2).filter(value => value.startsWith('--'));
const part = name => !only.length || only.includes('--' + name);
const profile = mkdtempSync(join(tmpdir(), 'paspm-home-loading-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], unexpected = [], failures = new Set();
const check = (ok, label) => { if (!ok) failures.add(label); };

// ---- Fictional Stores. The numbers are [Enjoy soon, In season, Product Promotions, Featured products, combos].
const layouts = { 'shop-a': [8, 9, 24, 9, 4], 'shop-b': [9, 24, 8, 24, 5], 'shop-c': [24, 8, 9, 8, 6], 'shop-big': [3, 0, 24, 0, 2], 'shop-few': [0, 0, 0, 0, 0] };
const totals = { 'shop-big': 1560, 'shop-few': 5 };
const names = { 'shop-a': 'Tiệm Bánh Hương Quê', 'shop-b': 'Tạp hóa Những Ngày Nắng', 'shop-c': 'Cà phê Phố Huế', 'shop-big': 'Siêu thị Trống Đồng', 'shop-few': 'Quầy Nhỏ' };
const stores = Object.keys(names).map(storeSlug => ({ storeSlug, name: names[storeSlug], industry: 'FOOD_BEVERAGE', iconUrl: null, bannerUrl: null }));
const kinds = ['Bánh mì bơ tỏi', 'Cà phê rang xay', 'Đường phèn', 'Gạo thơm', 'Hạt điều rang muối', 'Mứt dâu Đà Lạt', 'Nước ép bưởi', 'Sữa tươi'];
const product = (storeSlug, n) => ({ productId: (Object.keys(names).indexOf(storeSlug) + 1) * 10_000 + n, name: `${kinds[Math.floor((n - 1) * 8 / (totals[storeSlug] ?? 40))]} ${String(n).padStart(4, '0')}`,
  description: null, imageUrl: null, unit: 'box', sellingPrice: 10_000 + n * 100, promotion: null, category: { categoryId: n % 20 + 1, name: `Danh mục ${n % 20 + 1}` },
  availability: n % 25 === 3 ? 'OUT_OF_STOCK' : 'AVAILABLE' });
const catalogue = Object.fromEntries(stores.map(({ storeSlug }) => [storeSlug, Array.from({ length: totals[storeSlug] ?? 40 }, (_, i) => product(storeSlug, i + 1))]));
const TYPES = ['EXPIRY', 'SEASONAL', 'PROMOTION', 'BANNER'];
const placed = (slug, type) => catalogue[slug].slice(0, layouts[slug][TYPES.indexOf(type)]).reverse().map(item => item.productId);
const home = store => ({ store, campaignName: 'x', fallbackType: null, personalisation: false, catalog: [], highlights: [], zones: [
  ...TYPES.filter(type => placed(store.storeSlug, type).length).map(type => ({ name: type, placements: [{ type, blockNo: 1, startPosition: 1, interactionKey: 'key-' + type,
    products: placed(store.storeSlug, type).map(id => catalogue[store.storeSlug].find(item => item.productId === id)) }] })),
  { name: 'BUNDLE', placements: Array.from({ length: layouts[store.storeSlug][4] }, (_, i) => ({ type: 'BUNDLE', blockNo: i + 1, startPosition: 1, bundleKey: 'combo-' + i, interactionKey: 'key-combo-' + (i + 1),
    products: catalogue[store.storeSlug].slice(i, i + 2) })) }] });

// ---- The server. `wait` and `broken` change single answers; `open` counts the catalogue pages asked for at the same time.
let signedIn = false, wait = {}, broken = {}, open = 0, peak = 0;
const sent = [];
const cart = store => ({ cartId: 9, store, version: 1, currency: 'VND', updatedAt: null, items: [], subtotal: 0, savings: 0 });
function answer(path, url, request) {
  const token = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  if (path === '/api/auth/refresh') return signedIn ? [200, token] : [401, {}];
  if (path === '/api/auth/login') { signedIn = true; return [200, token]; }
  if (path === '/api/auth/me') return [200, { userId: 12, name: 'Khách Mẫu', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true }];
  if (path === '/api/storefront/stores') return [200, stores];
  const [, slug, rest] = path.match(/^\/api\/storefront\/([\w-]+)\/(.*)$/) ?? [];
  const store = stores.find(item => item.storeSlug === slug);
  if (!store) return slug ? [404, {}] : undefined;
  if (rest === 'home') return [200, home(store)];
  if (rest === 'category-shelves') return [200, [1, 2].map(id => ({ type: 'CATEGORY', categoryId: id, name: `Danh mục ${id}`, products: catalogue[slug].filter(item => item.category.categoryId === id).slice(0, 8) })).filter(row => row.products.length)];
  if (rest === 'products') { const page = Number(url.searchParams.get('page')), size = Number(url.searchParams.get('pageSize'));
    return [200, { items: catalogue[slug].slice(page * size, (page + 1) * size), page, pageSize: size, totalElements: catalogue[slug].length }]; }
  if (rest === 'interactions') { sent.push(JSON.parse(request.postData)); return [202, {}]; }
  if (rest.startsWith('cart')) return [200, cart(store)];
  if (rest.startsWith('products/')) return [200, rest.includes('/', 9) ? [] : catalogue[slug].find(item => rest.endsWith('/' + item.productId))];
}

let call, evaluate, ws;
const calls = [];
async function connect(url) {
  ws = new WebSocket(url);
  const waiting = new Map();
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let id = 0;
  call = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id, timer = setTimeout(() => { waiting.delete(key); reject(new Error('CDP timeout: ' + method)); }, 15000);
    waiting.set(key, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: key, method, params }));
  });
  async function respond({ requestId, request }) {
    const url = new URL(request.url), path = url.pathname;
    if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return call('Fetch.continueRequest', { requestId });
    if (url.origin !== origin) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    if (!path.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
    const key = path + (path.endsWith('/products') ? '?' + url.searchParams.get('page') : '');
    calls.push(key);
    if (path.endsWith('/products')) peak = Math.max(peak, ++open);
    await sleep(wait[key] ?? wait[path] ?? 5);
    if (path.endsWith('/products')) open--;
    const [status, body] = broken[key] ?? answer(path, url, request) ?? (path === '/api/notifications/unread-count' ? [200, { unreadCount: 0 }] : []);
    if (!status) unexpected.push(request.method + ' ' + path);
    return call('Fetch.fulfillRequest', { requestId, responseCode: status ?? 500, responseHeaders: [{ name: 'Content-Type', value: 'application/json' },
      ...(path.startsWith('/api/auth/') ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : [])], body: Buffer.from(JSON.stringify(body ?? {})).toString('base64') });
  }
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data), known = waiting.get(message.id);
    if (known) { waiting.delete(message.id); clearTimeout(known.timer); message.error ? known.reject(new Error(message.error.message)) : known.resolve(message.result); }
    else if (message.method === 'Fetch.requestPaused') void respond(message.params).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); });
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' ').slice(0, 300));
  });
  evaluate = async expression => {
    const value = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (value.exceptionDetails) throw new Error((value.exceptionDetails.exception?.description || value.exceptionDetails.text) + '\n' + expression.slice(0, 300));
    return value.result?.value;
  };
  await call('Page.enable'); await call('Runtime.enable'); await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
}
async function until(expression, label = expression) {
  for (const end = Date.now() + 12000; Date.now() < end; await sleep(30)) if (await evaluate(expression).catch(() => false)) return;
  throw new Error(`UI timeout: ${label} ${JSON.stringify({ unexpected, errors, calls: calls.slice(-6), at: await evaluate('location.href'), text: await evaluate('document.body.innerText.slice(0, 500)') })}`);
}
const sizes = [[1280, 680], [768, 1024], [390, 844], [320, 568]];
const size = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
const settle = () => evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => done(1), 30))))');
const text = (key, language, params = {}) => { const entry = messages[key][language === 'vi' ? 1 : 0];
  return (typeof entry === 'string' ? entry : params.count === 1 ? entry.one : entry.other).replace(/\{(\w+)\}/g, (_, name) => params[name]); };
const count = '.catalog-result-count';
const countIs = (number, language = 'en') => `document.querySelector('${count}')?.textContent === ${JSON.stringify(text('common.productCount', language, { count: number }))}`;
async function openHome(slug, language = 'en', ready = countIs(totals[slug] ?? 40, language)) {
  await evaluate(`window.__old = 1; try { localStorage.setItem('paspm.language', '${language}') } catch {}`);
  await call('Page.navigate', { url: `${origin}/customer-home?store=${slug}` });
  await until(`!window.__old && (${ready})`, `${slug} ${language}`);
  await settle();
}
const pickStore = slug => evaluate(`(() => { const select = document.querySelector('.customer-header-store select'); select.value = '${slug}'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
async function picture(name, full = false) {
  if (!pictures) return;
  const { data } = await call('Page.captureScreenshot', { format: 'jpeg', quality: 74, captureBeyondViewport: full });
  mkdirSync(pictures, { recursive: true });
  writeFileSync(join(pictures, name + '.jpg'), Buffer.from(data, 'base64'));
}
/** Nothing wider than the screen, no cut heading or button text. */
const fits = `(() => { const bad = []; if (document.documentElement.scrollWidth > innerWidth) bad.push('page is ' + document.documentElement.scrollWidth + ' wide');
  for (const node of document.querySelectorAll('[data-module] h2, .customer-show-all, .customer-home-pagination button, .customer-home-pagination span')) { if (!node.checkVisibility()) continue;
    const box = node.getBoundingClientRect(); if (box.left < -1 || box.right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 1) bad.push('cut: ' + node.textContent); }
  for (const node of document.querySelectorAll('.customer-show-all, .customer-home-pagination button, .customer-row-arrows button')) { if (!node.checkVisibility()) continue;
    const box = node.getBoundingClientRect(); if (box.width < 43.9 || box.height < 43.9) bad.push('small: ' + node.textContent + ' ' + Math.round(box.width) + 'x' + Math.round(box.height)); }
  return bad; })()`;
const fit = async where => { for (const problem of await evaluate(fits)) check(false, `${where}: ${problem}`); };

// ---- Long sections.
const section = type => `document.querySelector('[data-module=${type}]')`;
const shown = type => evaluate(type === 'BUNDLE' ? `[...${section(type)}.querySelectorAll('.customer-combo-card')].map(card => Number(card.dataset.placement))`
  : `[...(${section(type)}?.querySelectorAll('.fm-product') ?? [])].map(card => Number(card.dataset.productId))`);
const button = type => `${section(type)}.querySelector('.customer-show-all')`;
async function sections() {
  for (const slug of ['shop-a', 'shop-b', 'shop-c']) for (const language of ['en', 'vi']) for (const [width, height] of sizes) {
    await size(width, height);
    await openHome(slug, language);
    const at = `${slug} ${language} ${width}`;
    await fit(at);
    for (const type of [...TYPES, 'BUNDLE']) {
      const all = type === 'BUNDLE' ? Array.from({ length: layouts[slug][4] }, (_, i) => i + 1) : placed(slug, type), limit = type === 'BUNDLE' ? 4 : 8;
      assert.deepEqual(await shown(type), all.slice(0, limit), `${at} ${type}: first items in server order`);
      if (all.length <= limit) { check(!await evaluate(`!!${button(type)}`), `${at} ${type}: a button although nothing is hidden`); continue; }
      const title = await evaluate(`${section(type)}.querySelector('h2').textContent`);
      const state = () => evaluate(`(() => { const b = ${button(type)}; return [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-expanded'), !!document.getElementById(b.getAttribute('aria-controls')), document.activeElement === b]; })()`);
      assert.deepEqual(await state(), [text('row.showAll', language, { count: all.length }), text('row.showAllOf', language, { count: all.length, title }), 'false', true, false], `${at} ${type} closed`);
      // The keyboard opens and closes it; the button keeps its place and the focus.
      const top = () => evaluate(`Math.round(${button(type)}.getBoundingClientRect().top)`);
      const enter = async () => { for (const kind of ['rawKeyDown', 'char', 'keyUp']) await call('Input.dispatchKeyEvent', { type: kind, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: kind === 'char' ? '\r' : undefined }); await settle(); };
      await evaluate(`(() => { const b = ${button(type)}; scrollBy(0, b.getBoundingClientRect().top - ${Math.round(height / 3)}); b.focus({ preventScroll: true }); })()`); await settle();
      const before = await top();
      await enter();
      assert.deepEqual(await state(), [text('row.showLess', language), text('row.showLessOf', language, { title }), 'true', true, true], `${at} ${type} open`);
      assert.deepEqual(await shown(type), all, `${at} ${type}: all items in server order`);
      check(Math.abs(await top() - before) <= 1, `${at} ${type}: opening moved the button from ${before} to ${await top()}`);
      check(await evaluate(`(() => { const row = document.getElementById(${button(type)}.getAttribute('aria-controls')); return row.scrollWidth <= row.clientWidth + 1 && !${section(type)}.querySelector('.customer-row-arrows'); })()`), `${at} ${type}: the open section still scrolls sideways`);
      await fit(`${at} ${type} open`);
      if (slug === 'shop-a' && type === 'PROMOTION') await picture(`section-open-${width}-${language}`);
      await enter();
      check(Math.abs(await top() - before) <= 1, `${at} ${type}: closing moved the button from ${before} to ${await top()}`);
      assert.deepEqual([(await shown(type)).length, (await state())[2], (await state())[4]], [limit, 'false', true], `${at} ${type} closed again`);
    }
    if (slug === 'shop-c') { await evaluate('scrollTo(0, 0)'); await picture(`sections-${width}-${language}`, true); }
  }
  // Another Store starts closed.
  await size(1280, 680); await openHome('shop-b');
  for (const type of ['EXPIRY', 'BUNDLE']) await evaluate(`${button(type)}.click()`);
  await settle(); assert.equal((await shown('BUNDLE')).length, 5);
  await pickStore('shop-c'); await until(`${section('EXPIRY')}?.querySelector('h2') && ${button('EXPIRY')}?.textContent.includes('24')`, 'the other Store');
  assert.deepEqual([(await shown('EXPIRY')).length, (await shown('BUNDLE')).length], [8, 4], 'changing Store closes the sections');
  await pickStore('shop-b'); await until(`${button('SEASONAL')}?.textContent.includes('24')`);
  assert.deepEqual([(await shown('EXPIRY')).length, (await shown('BUNDLE')).length], [8, 4], 'coming back finds them closed');

  // A product or combo behind the button reports the same source as one in front of it.
  await call('Page.navigate', { url: `${origin}/login?returnStore=shop-b&returnHome=1` }); await until('!!document.querySelector("#identifier")');
  await evaluate(`(() => { for (const [id, value] of [['identifier', 'fixture@example.invalid'], ['passcode', 'Fixture-password-2026!']]) { const input = document.getElementById(id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); } document.querySelector('#identifier').closest('form').requestSubmit(); })()`);
  await until('!!document.querySelector(".customer-header-account button .avatar, .customer-header-account button") && !document.querySelector(".customer-sign-in")', 'signed in');
  const ids = placed('shop-b', 'BANNER');
  for (const [index, hidden] of [[0, false], [20, true]]) {
    await openHome('shop-b'); sent.length = 0;
    if (hidden) { await evaluate(`${button('BANNER')}.click()`); await settle(); }
    await evaluate(`${section('BANNER')}.querySelectorAll('.fm-product')[${index}].querySelector('.fm-add-cart').click()`);
    await evaluate(`${section('BANNER')}.querySelectorAll('.fm-product')[${index}].querySelector('.fm-picture-button').click()`);
    await until(`location.pathname === '/product/${ids[index]}'`); await sleep(50);
    assert.deepEqual(sent.map(({ interactionId, ...event }) => { assert.ok(interactionId); return event; }), ['ADD_TO_CART_CLICK', 'CLICK'].map(eventType => ({ eventType, interactionKey: 'key-BANNER', productId: ids[index] })), `product ${index}`);
  }
  for (const index of [0, 4]) {
    await openHome('shop-b'); sent.length = 0;
    await evaluate(`${button('BUNDLE')}.click()`); await settle();
    await evaluate(`${section('BUNDLE')}.querySelectorAll('.customer-combo-card')[${index}].querySelector('.customer-combo-card-actions button').click()`); await sleep(80);
    assert.deepEqual(sent.map(event => [event.eventType, event.interactionKey]), [['ADD_TO_CART_CLICK', 'key-combo-' + (index + 1)]], `combo ${index}`);
  }
  signedIn = false; await call('Network.clearBrowserCookies');
}

// ---- Page numbers.
const pagination = `document.querySelector('.customer-home-pagination')`;
const numbers = () => evaluate(`[...document.querySelectorAll('.customer-page-numbers > *')].map(node => node.textContent + (node.getAttribute('aria-current') === 'page' ? '*' : '')).join(' ')`);
const firstName = () => evaluate('document.querySelector("#fm-products .fm-product h3").textContent.trim()');
async function pages() {
  for (const language of ['en', 'vi']) for (const [width, height] of sizes) {
    await size(width, height); await openHome('shop-big', language);
    const at = `pages ${language} ${width}`, wide = width > 720;
    const label = key => JSON.stringify(text(key, language));
    const press = selector => evaluate(`(() => { const b = ${pagination}.querySelector(${JSON.stringify(selector)}); b.focus(); b.click(); })()`);
    const seen = async (page, list) => {
      await until(`document.querySelector('.customer-page-of').textContent === ${JSON.stringify(text('common.pageOf', language, { page, total: 130 }))}`, `${at} page ${page}`); await settle();
      assert.equal(await numbers(), list, at);
      assert.deepEqual(await evaluate(`[${pagination}.getAttribute('aria-label'), document.querySelector('.customer-page-numbers').checkVisibility(), document.querySelector('.customer-page-of').checkVisibility(),
        ${pagination}.querySelector('[aria-label=${label('common.previousPage')}]').disabled, ${pagination}.querySelector('[aria-label=${label('common.nextPage')}]').disabled,
        document.querySelector('.customer-page-numbers [aria-current=page]').getAttribute('aria-label'), document.querySelectorAll('#fm-products .fm-product').length]`),
      [text('home.productPages', language), wide, !wide, page === 1, page === 130, text('common.page', language, { page }), 12], `${at} page ${page}`);
      await fit(`${at} page ${page}`);
    };
    const moved = async page => { const place = await evaluate(`(() => { const title = document.getElementById('fm-products-title'), box = title.getBoundingClientRect(); return [document.activeElement === title, box.top >= 0 && box.bottom <= innerHeight]; })()`);
      assert.deepEqual(place, [true, true], `${at} page ${page}: the heading has the focus and is in view`); };
    const shot = async page => { await evaluate(`${pagination}.scrollIntoView({ block: 'center' })`); await settle(); await picture(`pages-${page}-${width}-${language}`); };
    await seen(1, '1* 2 3 … 130'); await shot('first');
    const names = [await firstName()];
    for (let page = 2; page <= 5; page++) { await press(`[aria-label=${label('common.nextPage')}]`); await until(`document.querySelector('.customer-page-numbers [aria-current]').textContent === '${page}'`); }
    await seen(5, '1 … 4 5* 6 … 130'); await moved(5); await shot('middle'); names.push(await firstName());
    await press('.customer-page-numbers button:last-child'); await seen(130, '1 … 128 129 130*'); await moved(130); await shot('last'); names.push(await firstName());
    await press(`[aria-label=${label('common.previousPage')}]`); await seen(129, '1 … 128 129* 130'); await moved(129);
    check(new Set(names).size === 3, `${at}: the same products on different pages`);
  }
  // A filter starts at page 1; a short list has no pages.
  await size(1280, 680); await openHome('shop-big');
  await evaluate('document.querySelector(".customer-page-numbers button:last-child").click()'); await settle();
  await evaluate('[...document.querySelectorAll(".store-chips button")].find(b => b.textContent === "Danh mục 7").click()');
  await until(countIs(78)); assert.equal(await numbers(), '1* 2 3 … 7');
  await openHome('shop-few'); assert.equal(await evaluate(`!!${pagination}`), false, 'no pages for five products');
}

// ---- Loading.
const body = 'document.body.innerText';
const storeCalls = (from = 0) => calls.slice(from).filter(path => path.startsWith('/api/storefront/'));
const search = value => evaluate(`(() => { const input = document.querySelector('.fm-search input'); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
async function loading() {
  await size(1280, 680);
  // Only the chosen Store is read, its pages at most three at a time.
  await sleep(400); // the Store list before this page asks for its counts
  calls.length = 0; peak = 0; await openHome('shop-big');
  assert.deepEqual(storeCalls().sort(), ['/api/storefront/stores', '/api/storefront/shop-big/home', '/api/storefront/shop-big/category-shelves', ...Array.from({ length: 16 }, (_, i) => '/api/storefront/shop-big/products?' + i)].sort());
  assert.equal(peak, 3);
  let from = calls.length; await pickStore('shop-few'); await until(countIs(5)); await sleep(100);
  assert.deepEqual(storeCalls(from).sort(), ['category-shelves', 'home', 'products?0'].map(path => '/api/storefront/shop-few/' + path), 'choosing another Store reads that Store only');
  await sleep(1100); from = calls.length;
  await evaluate('window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange"))'); await sleep(300);
  assert.deepEqual(storeCalls(from).sort(), ['home', 'products?0'].map(path => '/api/storefront/shop-few/' + path), 'coming back reads the chosen Store only');

  // A slow large catalogue: introduction and rows are there, nothing final is said too early.
  for (const language of ['en', 'vi']) for (const [width, height] of sizes) {
    wait = { '/api/storefront/shop-big/products?3': 2500 }; await size(width, height);
    await openHome('shop-big', language, 'document.querySelectorAll("#fm-products .fm-product").length === 12');
    const wrong = async label => { for (const key of ['home.noProductsFound', 'home.noProductsYet', 'header.noMatches']) check(!(await evaluate(body)).includes(text(key, language)), `${label} ${language} ${width}: "${text(key, language)}" while loading`);
      check(await evaluate(`document.querySelector('${count}').textContent`) === text('home.productsLoading', language), `${label} ${language} ${width}: count "${await evaluate(`document.querySelector('${count}').textContent`)}"`); };
    await wrong('first products');
    assert.equal(await evaluate('document.querySelector("#home-title").textContent'), names['shop-big']);
    check((await evaluate('document.querySelector(".freshora-hero p").innerText')).startsWith(text('home.productTotal', language, { count: 1560 })), 'the introduction knows the total');
    assert.equal(await evaluate('document.querySelectorAll("[data-module=EXPIRY] .fm-product").length + document.querySelectorAll("[data-category-shelf]").length'), 5, 'the rows do not wait for the catalogue');
    assert.equal(await evaluate('document.querySelectorAll(".store-chips, .customer-page-numbers").length'), 0, 'no half list of categories or pages');
    const order = await evaluate('[...document.querySelectorAll("#fm-products .fm-product")].map(card => card.dataset.productId).join()');
    await evaluate('document.getElementById("fm-products").scrollIntoView()'); await settle(); await fit(`loading ${language} ${width}`); await picture(`loading-${width}-${language}`);
    await search('sua tuoi 1559'); await settle(); await wrong('search'); await picture(`loading-search-${width}-${language}`);
    await until(countIs(1, language), 'the last page holds the product'); await search(''); await until(countIs(1560, language));
    assert.equal(await evaluate('[...document.querySelectorAll("#fm-products .fm-product")].map(card => card.dataset.productId).join()'), order, 'the first page did not change when the rest came');
    assert.equal(await evaluate('document.querySelectorAll(".store-chips button").length'), 21);
  }
  wait = {}; await size(1280, 680); await openHome('shop-big');
  await search('khong co'); await until(`${body}.includes(${JSON.stringify(text('home.noProductsFound', 'en'))}) && ${countIs(0)}`, 'a real empty result'); await search('');
  // Sorting and filters cover the whole Store.
  const select = (selector, value) => evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); node.value = '${value}'; node.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await select('.catalog-sort-select select', 'priceDesc'); await settle(); assert.match(await firstName(), /1560$/);
  // Sorted by price, the first page is known only at the end.
  wait = { '/api/storefront/shop-big/products?3': 1200 }; await openHome('shop-big', 'en', 'document.querySelectorAll("#fm-products .fm-product").length === 12');
  await select('.catalog-sort-select select', 'priceDesc'); await settle();
  assert.equal(await evaluate('document.querySelectorAll("#fm-products .fm-product").length'), 0, 'no half sorted list'); await until(countIs(1560)); assert.match(await firstName(), /1560$/);

  // One failed page: the present error and "Try again"; rows stay.
  for (const language of ['en', 'vi']) {
    wait = {}; broken = { '/api/storefront/shop-big/products?7': [500, {}] };
    await openHome('shop-big', language, `${body}.includes(${JSON.stringify(text('home.productsFailed', language))})`);
    assert.equal(await evaluate('document.querySelectorAll("[data-module=EXPIRY] .fm-product").length'), 3);
    await evaluate('document.querySelector("#fm-products [role=alert]").scrollIntoView({ block: "center" })'); await picture(`page-failed-1280-${language}`);
    broken = {}; await evaluate(`[...document.querySelectorAll('#fm-products button')].find(b => b.textContent === ${JSON.stringify(text('common.tryAgain', language))}).click()`);
    await until(countIs(1560, language), 'recovered');
  }
  // The Store list fails: one error for the page, and "Try again" reads it.
  broken = { '/api/storefront/stores': [503, {}] }; from = calls.length;
  await openHome('shop-few', 'en', `${body}.includes(${JSON.stringify(text('home.failed', 'en'))})`);
  check(!storeCalls(from).some(path => /\/(home|products\?\d+)$/.test(path)), 'a Store was read without the list');
  broken = {}; await evaluate(`[...document.querySelectorAll('#fm-main button')].find(b => b.textContent === ${JSON.stringify(text('common.tryAgain', 'en'))}).click()`); await until(countIs(5));
  // The Store closes while the customer is away.
  await sleep(1100); const kept = stores.splice(stores.findIndex(store => store.storeSlug === 'shop-few'), 1);
  await evaluate('window.dispatchEvent(new Event("focus"))'); await until(`${body}.includes(${JSON.stringify(text('home.notFound', 'en'))})`, 'a closed Store is not found'); stores.push(...kept);

  // Fast changes: late answers of the Stores before never show, and the focus stays in the list.
  wait = { '/api/storefront/shop-a/home': 900, '/api/storefront/shop-a/products?0': 900, '/api/storefront/shop-big/products': 300 };
  await openHome('shop-few');
  for (const slug of ['shop-a', 'shop-big', 'shop-b']) { await pickStore(slug); await sleep(120); }
  await until(countIs(40)); await sleep(1200);
  assert.deepEqual(await evaluate(`[document.querySelector('#home-title').textContent, location.search, [...new Set([...document.querySelectorAll('#fm-main .fm-product')].map(card => card.dataset.productId[0]))].join()]`), [names['shop-b'], '?store=shop-b', '2']);
  wait = {}; const inList = '.catalog-store-select select';
  await evaluate(`(() => { const s = document.querySelector('${inList}'); s.scrollIntoView({ block: 'center' }); s.focus(); s.value = 'shop-c'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`document.querySelector('#home-title').textContent === ${JSON.stringify(names['shop-c'])} && ${countIs(40)} && !!${section('EXPIRY')}`); await settle();
  assert.equal(await evaluate(`document.activeElement === document.querySelector('${inList}')`), true, 'the Store choice keeps the focus');

  // Another Store: under its name, no product of the Store before, not even for one frame.
  await openHome('shop-a'); await settle();
  wait = { '/api/storefront/shop-b/home': 700, '/api/storefront/shop-b/products': 700 };
  await evaluate(`(() => { window.__mixed = []; const title = document.querySelector('#home-title'); const look = () => {
    if (title.textContent === ${JSON.stringify(names['shop-b'])}) { window.__looked = (window.__looked ?? 0) + 1; for (const card of document.querySelectorAll('#fm-main [data-product-id]')) if (card.dataset.productId[0] !== '2') window.__mixed.push(card.dataset.productId); }
    window.__look = requestAnimationFrame(look); }; look(); })()`);
  await pickStore('shop-b'); await until(countIs(40)); await settle();
  const mixed = await evaluate('(cancelAnimationFrame(window.__look), { looked: window.__looked, wrong: [...new Set(window.__mixed)] })');
  check(mixed.looked > 3 && !mixed.wrong.length, 'products of the Store before under the new name: ' + JSON.stringify(mixed));

  // Coming back to the tab reads a large catalogue again: the list stays complete until the new one is.
  wait = {}; await openHome('shop-big'); await until(countIs(1560)); await sleep(1100);
  wait = { '/api/storefront/shop-big/products': 60 };
  await evaluate(`(() => { window.__counts = []; const look = () => { window.__counts.push(document.querySelector('${count}')?.textContent ?? 'no count'); window.__look = requestAnimationFrame(look); }; look(); })()`);
  from = calls.length;
  await evaluate('window.dispatchEvent(new Event("focus"))');
  for (let n = 0; n < 60 && calls.slice(from).filter(one => /products/.test(one)).length < 16; n++) await sleep(50);
  await sleep(300);
  assert.equal(calls.slice(from).filter(one => /products/.test(one)).length, 16);
  check(JSON.stringify(await evaluate('(cancelAnimationFrame(window.__look), [...new Set(window.__counts)])')) === JSON.stringify([text('common.productCount', 'en', { count: 1560 })]), 'the list became shorter after coming back: ' + await evaluate('[...new Set(window.__counts)].join()'));

  // Movement while loading, with slow answers as in the check of Direction A.
  const shifts = {};
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${() => {
    window.__shift = { total: 0, moves: [] };
    new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
      window.__shift.total += entry.value;
      window.__shift.moves.push(entry.value.toFixed(4) + ' ' + entry.sources.map(({ node, previousRect: a, currentRect: b }) => { const element = node?.nodeType === 3 ? node.parentElement : node;
        return `${element?.tagName}.${element?.className} ${[a, b].map(r => [r.x, r.y, r.width, r.height].map(Math.round).join()).join(' -> ')}`; }).join('; '));
    } }).observe({ type: 'layout-shift', buffered: true });
  }})()` });
  for (const slug of ['shop-b', 'shop-big']) for (const [width, height] of [[1280, 680], [1440, 780], [768, 1024], [390, 844]]) {
    wait = { '/api/storefront/stores': 500, [`/api/storefront/${slug}/home`]: 1100, [`/api/storefront/${slug}/category-shelves`]: 1100, [`/api/storefront/${slug}/products`]: 400 };
    await size(width, height); await openHome(slug); await sleep(200);
    const { total, moves } = await evaluate('window.__shift'); shifts[`${slug} ${width}`] = Number(total.toFixed(4));
    check(total <= (width === 390 ? 0.004 : 0.01), `${slug} ${width}: layout shift ${total.toFixed(4)}: ${moves.join(' | ')}`);
  }
  wait = {}; process.stdout.write('Layout shift: ' + JSON.stringify(shifts) + '\n');
}

try {
  await connect(await waitForDevToolsPage(profile));
  await call('Page.navigate', { url: origin + '/customer-home' }); await until('!!document.querySelector(".customer-header")');
  if (part('sections')) await sections();
  if (part('pages')) await pages();
  if (part('loading')) await loading();
  assert.deepEqual([...failures], []);
  assert.deepEqual([...new Set(unexpected)], []);
  assert.deepEqual(errors, []);
  process.stdout.write(`PASS: one Store at a time, long sections and page numbers${only.length ? ' (' + only.join(' ') + ')' : ''}.\n`);
} finally {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ id: 1e6, method: 'Browser.close' }));
  await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(3000)]);
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
