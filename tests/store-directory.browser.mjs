// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN) and CUSTOMER_TEST_CHROME set to Chrome's executable.
// Browser fixture: the Store directory at /customer-home, its routes, and the size of the product picture.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-directory-'));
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

const store = (storeSlug, name, industry, iconUrl = null) => ({ storeSlug, name, industry, iconUrl, bannerUrl: null });
const allStores = [
  store('demo-a', 'Demo Store A', 'FOOD_BEVERAGE', '/fixture/logo.svg'),
  store('glow', 'Glow Beauty', 'COSMETICS'),
  store('rice', 'Rice Corner', 'FOOD_BEVERAGE'),
  store('moda', 'Moda House', 'FASHION'),
];
const totals = { 'demo-a': 12, glow: 1, moda: 0 }; // The count of "rice" fails.
const bread = { productId: 11, name: 'Bread from A', description: null, imageUrl: null, unit: 'loaf', sellingPrice: 42000,
  category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' };
const soap = { ...bread, productId: 22, name: 'Soap', sellingPrice: 30000 };
let stores = allStores, storesStatus = 200, storesDelay = 0;
const requests = [], unexpected = [];

async function respond({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname === '/fixture/logo.svg') return page.call('Fetch.fulfillRequest', { requestId, responseCode: 200,
    responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }],
    body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="green"/></svg>').toString('base64') });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  requests.push(url.pathname + url.search);
  let body, status = 200;
  const match = /^\/api\/storefront\/([a-z-]+)\/(home|products|cart)(?:\/(\d+))?$/.exec(url.pathname);
  if (url.pathname === '/api/auth/login') {
    signedIn = true;
    body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  } else if (url.pathname === '/api/auth/refresh') {
    if (signedIn) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
    else { status = 401; body = { error: 'Signed out' }; }
  } else if (url.pathname === '/api/auth/logout') { signedIn = false; body = {}; }
  else if (url.pathname === '/api/auth/me') {
    body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  } else if (url.pathname === '/api/storefront/stores') {
    await sleep(storesDelay);
    status = storesStatus; body = status === 200 ? stores : { error: 'down' };
  } else if (request.method === 'GET' && /^\/api\/storefront\/[a-z-]+\/(category-shelves|(products\/\d+|cart)\/(category-shelf|related-products))$/.test(url.pathname)) {
    body = [];
  } else if (match) {
    const [, slug, what, productId] = match;
    const found = allStores.find(item => item.storeSlug === slug);
    const product = slug === 'demo-a' ? bread : soap;
    if (!found) { status = 404; body = { error: 'Store not found' }; }
    else if (what === 'home') body = { store: found, campaignName: null, fallbackType: 'DEFAULT_CATALOG', zones: [], catalog: [], highlights: [] };
    else if (what === 'cart') body = { cartId: 1, store: found, version: 1, currency: 'VND', updatedAt: null, items: [], subtotal: 0 };
    else if (productId) body = product;
    else if (slug === 'rice' && url.searchParams.get('pageSize') === '1') { status = 500; body = { error: 'down' }; }
    else body = { items: [product], page: 0, pageSize: Number(url.searchParams.get('pageSize')) || 20,
      totalElements: url.searchParams.get('pageSize') === '1' ? totals[slug] ?? 0 : 1 };
  }
  if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 }; // the bell
  if (body === undefined) { unexpected.push(`${request.method} ${url.pathname}`); status = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [
    { name: 'Content-Type', value: 'application/json' },
    ...(url.pathname === '/api/auth/login' ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : []),
  ], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

let page, signedIn = false;
const failures = [];
const check = async (expression, label) => { if (!await page.evaluate(expression)) failures.push(label); };
/** A step that the next ones depend on: recorded and skipped over, so one missing screen reports everything. */
async function until(expression, label, soft = false) {
  const end = Date.now() + (soft ? 4000 : 12000);
  while (Date.now() < end) { if (await page.evaluate(expression)) return true; await sleep(40); }
  if (soft) { failures.push(label); return false; }
  throw new Error(`UI timeout: ${label} ${JSON.stringify({ failures, unexpected, text: await page.evaluate('location.href + " " + document.body.innerText.slice(0, 700)') })}`);
}
const waitFor = (expression, label) => until(expression, label, true);
const go = async path => { await page.call('Page.navigate', { url: origin + path }); await until('document.readyState === "complete" && !!document.querySelector(".customer-header")', 'page ' + path); };
const at = path => `location.pathname + location.search === ${JSON.stringify(path)}`;
const cards = 'document.querySelectorAll(".customer-directory-card")';
const names = `[...${cards}].map(card => card.querySelector("strong").textContent)`;
const directory = `document.querySelector("#directory-title")?.textContent === "All stores" && ${cards}.length > 0`;
const home = name => `document.querySelector("#home-title")?.textContent === ${JSON.stringify(name)}`;
const click = expression => page.evaluate(`(${expression})?.click()`);
const textButton = (scope, text) => `[...document.querySelectorAll(${JSON.stringify(scope + ' button, ' + scope + ' a')})].find(el => el.textContent.trim() === ${JSON.stringify(text)})`;
const type = value => page.evaluate(`(() => { const input = document.querySelector('.customer-header input[type="search"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
async function key(name) {
  const [code, text] = name === 'Enter' ? [13, '\r'] : name === 'Space' ? [32, ' '] : [9, ''];
  const value = name === 'Space' ? ' ' : name;
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: value, code: name, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
  await page.call('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code: name, windowsVirtualKeyCode: code });
}
const size = (width, height) => page.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const shot = async name => {
  if (!process.env.PASPM_DIRECTORY_EVIDENCE) return;
  const image = await page.call('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(process.env.PASPM_DIRECTORY_EVIDENCE, name + '.png'), Buffer.from(image.data, 'base64'));
};

async function directoryRules() {
  await size(1280, 800);
  requests.length = 0;
  await go('/customer-home');
  if (!await waitFor(directory, 'the home without a Store is the directory')) return false;
  await check(at('/customer-home'), 'no Store is put in the address');
  await check(`JSON.stringify(${names}) === JSON.stringify(["Demo Store A","Glow Beauty","Rice Corner","Moda House"])`, 'every Store, in API order');
  await check(`[...${cards}].every(card => card.tagName === 'A' && card.getAttribute('href').startsWith('/customer-home?store='))`, 'the whole card is one link');
  await waitFor(`${cards}[0].innerText.includes('12 products') && ${cards}[1].innerText.includes('1 product') && ${cards}[3].innerText.includes('0 products')`, 'product counts');
  await check(`${cards}[0].innerText.includes('Food & beverage') && ${cards}[1].innerText.includes('Cosmetics')`, 'readable industry labels');
  await check(`!/product/.test(${cards}[2].innerText)`, 'a failed count is hidden on that card only');
  await check(`!!${cards}[0].querySelector('img') && !${cards}[1].querySelector('img') && ${cards}[1].querySelector('.customer-directory-logo svg.lucide-sparkles')?.getBoundingClientRect().width > 0`, 'logo, else the industry icon');
  await check(`!/km|min|delivery|rating|★/i.test(document.querySelector('.customer-directory-grid').innerText)`, 'no invented facts');
  const apiCalls = requests.filter(path => path.startsWith('/api/storefront/'));
  if (apiCalls.some(path => path.includes('/home')) || apiCalls.some(path => path.includes('/products') && !/pageSize=1(&|$)/.test(path)))
    failures.push('the directory loads no catalogue or layout: ' + apiCalls.join(' '));
  await check(`document.querySelector('.customer-header-store select').value === '' && document.querySelector('.customer-header-store option:checked').textContent === 'Choose a store'`, 'the picker says Choose a store');
  await check(`document.querySelector('.customer-header input[type="search"]').placeholder === 'Search stores'`, 'search placeholder');

  const tabs = '.customer-directory-tabs';
  await check(`JSON.stringify([...document.querySelectorAll('${tabs} button')].map(b => b.textContent.trim())) === JSON.stringify(["All stores","Food & beverage","Cosmetics","Fashion"])`, 'one tab per industry that has a Store');
  await check(`[...document.querySelectorAll('${tabs} button')].every(b => b.querySelector('svg'))`, 'tab icons');
  await page.evaluate(`(${textButton(tabs, 'Cosmetics')})?.focus()`); await key('Space');
  await waitFor(`${cards}.length === 1 && (${textButton(tabs, 'Cosmetics')}).getAttribute('aria-pressed') === 'true'`, 'a tab filters by keyboard');
  await click(textButton(tabs, 'All stores'));

  await type('glow'); await waitFor(`${cards}.length === 1`, 'search by Store name');
  await check(`!document.querySelector('.customer-search-results')`, 'no product suggestions on the directory');
  await type('zzz'); await waitFor(`${cards}.length === 0 && document.body.innerText.includes('No store matches')`, 'no match state');
  await click(textButton('#directory-main', 'Show all stores'));
  await waitFor(`${cards}.length === 4 && document.querySelector('.customer-header input[type="search"]').value === ''`, 'clearing the search');

  for (const [width, columns] of [[1280, 3], [768, 2], [390, 1]]) {
    await size(width, 800); await sleep(150);
    await check(`new Set([...${cards}].map(card => Math.round(card.getBoundingClientRect().left))).size === ${columns}`, `${columns} columns at ${width}px`);
    await check('document.documentElement.scrollWidth <= innerWidth', `no sideways scroll at ${width}px`);
    await shot('directory-' + width);
  }
  await size(1280, 680); await sleep(150); await shot('directory-1280x680');
  await size(1440, 780); await sleep(150); await shot('directory-1440x780');
  return true;
}

async function routes() {
  await size(1280, 800);
  await go('/customer-home');
  // Keyboard: Tab reaches a card and Enter opens its Store.
  await page.evaluate(`(${textButton('.customer-directory-tabs', 'Fashion')})?.focus()`);
  await key('Tab');
  await check(`document.activeElement === ${cards}[0]`, 'Tab goes from the tabs to the first card');
  await key('Enter');
  await waitFor(`${at('/customer-home?store=demo-a')} && ${home('Demo Store A')}`, 'a card opens its Store home');
  await page.evaluate('history.back()');
  await waitFor(`${at('/customer-home')} && ${directory}`, 'Back returns to the directory');
  await page.evaluate('history.forward()');
  await waitFor(`${at('/customer-home?store=demo-a')} && ${home('Demo Store A')}`, 'Forward returns to the Store');
  await page.call('Page.reload');
  await sleep(300);
  await waitFor(home('Demo Store A'), 'refresh keeps the Store');
  // Logo, Stores menu and the product breadcrumb lead to the directory.
  await click('document.querySelector(".customer-header .fm-logo")');
  await waitFor(`${at('/customer-home')} && ${directory}`, 'the logo goes to the directory');
  await page.call('Page.reload');
  await sleep(300);
  await waitFor(directory, 'refresh keeps the directory');
  await go('/customer-home?store=demo-a');
  await until(home('Demo Store A'), 'Store home');
  await click(textButton('.customer-navigation', 'Stores'));
  await waitFor(`${at('/customer-home')} && ${directory}`, 'the Stores menu goes to the directory');
  await go('/product/11?store=demo-a');
  await until('!!document.querySelector(".customer-product-purchase h1")', 'product page');
  await click(textButton('.customer-product-breadcrumb', 'Home'));
  await waitFor(`${at('/customer-home')} && ${directory}`, 'Home in the breadcrumb goes to the directory');
  // Old links and unknown Stores.
  await go('/customer-home?store=glow');
  await waitFor(home('Glow Beauty'), 'an old ?store= link opens that Store');
  await go('/storefront?store=glow');
  await waitFor(`${at('/customer-home?store=glow')} && ${home('Glow Beauty')}`, 'the old storefront link opens that Store');
  await go('/customer-home?store=nope');
  await waitFor('document.querySelector("#fm-main")?.innerText.includes("Store not found")', 'an unknown Store says so');
  await check('!document.body.innerText.includes("Demo Store A\\n\\nDiscover")', 'an unknown Store opens no other Store');
  await click(textButton('#fm-main', 'See all stores'));
  await waitFor(`${at('/customer-home')} && ${directory}`, 'from an unknown Store back to the directory');
  await go('/customer-home?store=Bad%20Slug');
  await waitFor(`${at('/customer-home')} && ${directory}`, 'a broken Store link shows the directory');
  await click('document.querySelector(".fm-cart-trigger")');
  await waitFor(at('/cart'), 'the cart icon opens the cart overview');
  // A product search typed where there is no Store waits for the shopper to choose one.
  await until('!!document.querySelector(".customer-header input[type=search]")', 'cart header');
  await type('bread');
  await page.evaluate('document.querySelector(".customer-header form").requestSubmit()');
  await waitFor(`${at('/customer-home')} && document.querySelector('.customer-directory-search')?.innerText.includes('bread')`, 'the search is kept for a chosen Store');
  await waitFor(`${cards}.length === 4`, 'the product search does not filter Store names');
  await click(`${cards}[0]`);
  await waitFor(`${home('Demo Store A')} && document.querySelector('.customer-header input[type=search]').value === 'bread'`, 'the chosen Store gets the search');
  // The picker opens a Store from the directory.
  await go('/customer-home');
  await until(directory, 'directory');
  await page.evaluate(`(() => { const select = document.querySelector('.customer-header-store select'); select.value = 'glow'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(`${at('/customer-home?store=glow')} && ${home('Glow Beauty')}`, 'the picker opens a Store');
}

async function session() {
  await go('/customer-home');
  await until(directory, 'directory');
  await click('document.querySelector(".customer-sign-in")');
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await check(`!!document.querySelector("#directory-title") && !document.querySelector("#home-title")`, 'the directory stays behind the sign-in form');
  await page.evaluate(`(()=>{for(const [id,value] of [['identifier','fixture@example.invalid'],['passcode','Fixture-password-2026!']]){
    const input=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('#identifier').closest('form').requestSubmit();})()`);
  await until('!!document.querySelector(".customer-header-account button[aria-label=\\"Account menu\\"]")', 'signed in');
  await waitFor(`${at('/customer-home')} && ${directory}`, 'sign-in returns to the directory');
  await click('document.querySelector(".customer-header-account button")');
  await click(textButton('.customer-header-account', 'Sign out'));
  await waitFor(`!!document.querySelector('.customer-sign-in') && ${at('/customer-home')} && ${directory}`, 'sign-out leaves the directory');
}

async function states() {
  storesDelay = 1500;
  await go('/customer-home');
  await waitFor('[...document.querySelectorAll("#directory-main [role=status]")].some(el => el.textContent.includes("Loading stores"))', 'loading state');
  await until(directory, 'loaded', true);
  storesDelay = 0;
  storesStatus = 503;
  await go('/customer-home');
  await waitFor('document.querySelector("#directory-main [role=alert]")?.innerText.includes("We could not load the stores")', 'error state');
  storesStatus = 200;
  await click(textButton('#directory-main', 'Try again'));
  await waitFor(directory, 'retry');
  stores = [];
  await go('/customer-home');
  await waitFor('document.querySelector("#directory-main")?.innerText.includes("No stores are open right now.")', 'empty state');
  stores = allStores.filter(item => item.industry === 'FOOD_BEVERAGE');
  await go('/customer-home');
  await waitFor(`${cards}.length === 2 && !document.querySelector('.customer-directory-tabs')`, 'no tabs for a single industry');
  stores = allStores;
}

/** The picture box: fully visible without scrolling on a low desktop screen; smaller widths are reported. */
async function picture() {
  for (const [width, height] of [[1280, 680], [1440, 780], [1100, 560], [768, 900], [390, 844]]) {
    await size(width, height);
    await go('/product/11?store=demo-a');
    await until('!!document.querySelector(".customer-product-purchase h1")', 'product page');
    await sleep(300);
    const boxes = await page.evaluate(`(() => Object.fromEntries(['gallery', 'purchase', 'layout'].map(name => {
      const r = document.querySelector('.customer-product-' + name).getBoundingClientRect();
      return [name, [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]];
    })))()`);
    process.stdout.write(`PICTURE ${width}x${height} ${JSON.stringify(boxes)}\n`);
    await shot(`product-${width}x${height}`);
    if (width <= 1000) continue;
    const [left, top, boxWidth, boxHeight] = boxes.gallery;
    if (Math.abs(boxWidth * 4 / 5 - boxHeight) > 1 || boxWidth > 440 || boxWidth < 280) failures.push(`5:4 food picture of at most 440px at ${width}x${height}: ${boxWidth}x${boxHeight}`);
    if (top < 0 || top + boxHeight > height) failures.push(`picture fully visible at ${width}x${height}: ends at ${top + boxHeight}`);
    const gap = boxes.purchase[0] - (left + boxWidth);
    if (gap < 0 || gap > 56) failures.push(`information next to the picture at ${width}x${height}: gap ${gap}`);
    if (boxes.purchase[2] > 600) failures.push(`comfortable line length at ${width}x${height}: ${boxes.purchase[2]}`);
    const icon = await page.evaluate(`(() => { const r = document.querySelector('.customer-product-gallery .customer-image-empty svg').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()`);
    if (icon[0] !== icon[1] || icon[0] < boxWidth * 0.15) failures.push(`placeholder icon scaled to the picture at ${width}x${height}: ${icon[0]}x${icon[1]}`);
  }
  // A product with a photo: the photo scales with the box.
  bread.imageUrl = '/images/customer-home/fresh/milk.webp';
  for (const [width, height] of [[1280, 680], [1440, 780]]) {
    await size(width, height);
    await go('/product/11?store=demo-a');
    await until('document.querySelector(".customer-product-photo")?.naturalWidth > 0', 'product photo');
    await sleep(300);
    const [box, photo] = await page.evaluate(`['.customer-product-gallery', '.customer-product-photo'].map(selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    })`);
    await shot(`product-photo-${width}x${height}`);
    if (photo.some((side, i) => side > box[i] || side < box[i] * 0.75)) failures.push(`photo scaled to the picture at ${width}x${height}: ${photo} in ${box}`);
  }
  bread.imageUrl = null;
}

try {
  const pageUrl = await waitForDevToolsPage(profile);
  assert.ok(pageUrl, 'Chrome DevTools started');
  const ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  const errors = [];
  page.on('Fetch.requestPaused', data => respond(data).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Network.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (await directoryRules()) { await routes(); await session(); await states(); }
  await picture();
  assert.deepEqual(failures, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write('PASS: Store directory, its routes and states, and the product picture.\n');
  ws.close();
} finally {
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
