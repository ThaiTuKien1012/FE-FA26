// Run with Vite serving locally: node --import tsx tests/customer-language.browser.mjs
// PO decision 2026-12-01: every customer-facing page is Vietnamese; staff pages stay English.
// Visits the customer home, Store page, product page, combo detail and cart at 390 px and 1440 px (guest and signed-in
// End-Customer), checks lang="vi" and scans visible text plus aria-label/title/placeholder/alt for leftover English UI words.
// Store, product and brand names come from the fixtures and are not UI copy; "menu" is a Vietnamese loanword (e.g. "Mở menu"). All API traffic is intercepted with fixtures.
// Optional PASPM_LANGUAGE_EVIDENCE=<dir> saves a full-page screenshot of every page and width.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { RECO_PRODUCTS as P, recoProducts, recoStorefrontFixture, STOREFRONT_SLUG, STOREFRONT_STORE } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const evidence = process.env.PASPM_LANGUAGE_EVIDENCE || null;
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-language-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(done => setTimeout(done, ms));
let ws, serial = 0, closing = false;
const pending = new Map(), calls = [], unexpected = [], errors = [], checks = [];
const call = (method, params = {}) => new Promise((done, reject) => {
  const id = ++serial; const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
  pending.set(id, { done: value => { clearTimeout(timer); done(value); }, reject: error => { clearTimeout(timer); reject(error); } });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evaluate(expression) {
  const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
}
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const products = recoProducts(origin);
const line = id => { const item = products.find(product => product.productId === id);
  return { itemId: 900 + id, productId: id, name: item.name, imageUrl: item.imageUrl, unit: item.unit, quantity: 1,
    unitPrice: item.sellingPrice, lineTotal: item.sellingPrice, state: 'AVAILABLE', addedFromBundle: false }; };
const cart = { cartId: 41, store: STOREFRONT_STORE, version: 3, currency: 'VND', updatedAt: null, items: [line(P.milk)], subtotal: 21000.5 };
let role = 'END_CUSTOMER';

async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/videos/')) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  calls.push({ path: url.pathname, method: request.method });
  let responseCode = 200, body, front;
  if (['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Khách Fixture', email: 'fixture@example.invalid', roleCode: role, storeId: null, status: 'ACTIVE', emailVerified: true };
  else if (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart` && request.method === 'GET') body = cart;
  else if (front = recoStorefrontFixture(url.pathname, request.method, origin, true)) { responseCode = front.status; body = front.body; }
  else { unexpected.push(request.method + ' ' + url.pathname); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

// English UI words that must not appear on a customer page. Store/product/brand names are removed before the scan.
const ENGLISH = /\b(Add|Added|All|Back|Browse|Cart|Clear|Close|Combo detail|Discover|Explore|Featured|Fresh|Home|Loading|More|Next|Open|Out of stock|In stock|Page|Pick|Picks|Previous|Price|Products?|Refresh|Saved?|Search|Shop|Show|Sign|Skip|Sort|Store|Stores|Today|Try|View|Visit|Welcome|Your)\b/;
const NAMES = ['RetailSpace', 'Fixture Store', 'Khách Fixture', 'fixture@example.invalid', ...products.map(product => product.name)];
async function scan(label) {
  const result = await evaluate(`(()=>{
    const roots=[...document.querySelectorAll('.customer-shopping')];
    const langs=roots.map(root=>root.getAttribute('lang'));
    const parts=[document.title];
    for(const root of roots){
      parts.push(root.innerText);
      for(const el of root.querySelectorAll('[aria-label],[title],[placeholder],img[alt]')) for(const name of ['aria-label','title','placeholder','alt']) if(el.hasAttribute(name)) parts.push(el.getAttribute(name));
    }
    return {langs, text: parts.join('\\n')};
  })()`);
  assert.ok(result.langs.length > 0 && result.langs.every(lang => lang === 'vi'), label + ': customer root has lang="vi" ' + JSON.stringify(result.langs));
  let text = result.text;
  for (const name of NAMES) text = text.split(name).join('');
  const offending = text.split('\n').map(item => item.trim()).filter(item => ENGLISH.test(item));
  assert.deepEqual(offending, [], label + ': no English UI text');
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, label + ': no horizontal overflow');
}
async function shot(name) {
  if (!evidence) return;
  const metrics = await call('Page.getLayoutMetrics');
  const height = Math.min(Math.ceil(metrics.cssContentSize.height), 9000);
  const image = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(metrics.cssLayoutViewport.clientWidth), height, scale: 1 } });
  writeFileSync(join(evidence, name + '.png'), Buffer.from(image.data, 'base64'));
}
async function viewport(width) { await call('Emulation.setDeviceMetricsOverride', { width, height: width < 768 ? 844 : 1000, deviceScaleFactor: 1, mobile: width < 768 }); await sleep(200); }
async function go(path) { await call('Page.navigate', { url: origin + path }); await until(`location.pathname + location.search === ${JSON.stringify(path)} || location.pathname === '/login'`, 'page ' + path); }
async function signIn(path) {
  await evaluate('localStorage.clear();sessionStorage.clear()'); await call('Network.clearBrowserCookies');
  const query = new URLSearchParams({ returnStore: STOREFRONT_SLUG }); if (path.startsWith('/cart')) query.set('returnCart', '1');
  await go('/login?' + query);
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await evaluate(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}));};set('identifier','fixture@example.invalid');set('passcode','Fixture-password-2026!');document.querySelector('#identifier').closest('form').requestSubmit();})()`);
  await until(`location.pathname + location.search === ${JSON.stringify(path)}`, 'signed in on ' + path);
}

const pages = [
  ['home', '/customer-home', '!!document.querySelector("#fm-stores-title")'],
  ['store', `/storefront?store=${STOREFRONT_SLUG}`, '!!document.querySelector("[data-module=BUNDLE] [data-combo]")'],
  ['product', `/product/${P.milk}?store=${STOREFRONT_SLUG}`, '!!document.querySelector("#product-combos-title")'],
  ['combo', `/storefront?store=${STOREFRONT_SLUG}&bundle=1`, '!!document.querySelector(".customer-combo-info")'],
];
try {
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => { const data = JSON.parse(event.data);
    if (data.id) { const item = pending.get(data.id); pending.delete(data.id); data.error ? item?.reject(new Error(data.error.message)) : item?.done(data.result); }
    else if (data.method === 'Fetch.requestPaused') void fixture(data.params).catch(error => { if (!closing && !/Invalid InterceptionId/.test(error.message)) errors.push(error.message); });
    else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text); });
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable');
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  for (const width of [390, 1440]) {
    await viewport(width);
    for (const [name, path, ready] of pages) {
      await go(path); await until(ready, name + ' ready'); await sleep(300);
      await scan(`${name} (guest) ${width}`); await shot(`${name}-guest-${width}`);
    }
  }
  checks.push('Guest: home, Store page, product page and combo detail are Vietnamese at 390 and 1440');
  for (const width of [390, 1440]) {
    await viewport(width);
    await signIn(`/cart?store=${STOREFRONT_SLUG}`);
    await until('!!document.querySelector("[data-module=CART_SUGGESTIONS]")', 'cart ready'); await sleep(300);
    await scan(`cart (customer) ${width}`); await shot(`cart-customer-${width}`);
    // In-app navigation keeps the fixture session (a full reload has no refresh cookie).
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Tiếp tục mua sắm')).click()");
    await until(`location.pathname === '/storefront' && !!document.querySelector('[data-module=BUNDLE]')`, 'Store page after the cart');
    await until('!!document.querySelector("button[aria-label=\\"Menu tài khoản\\"]")', 'signed-in header'); await sleep(300);
    await evaluate('document.querySelector("button[aria-label=\\"Menu tài khoản\\"]").click()');
    await until('!!document.querySelector("[role=group][aria-label=\\"Thao tác tài khoản\\"]")', 'account menu');
    await scan(`store with account menu (customer) ${width}`); await shot(`store-account-menu-${width}`);
  }
  checks.push('End-Customer: cart and the account menu are Vietnamese at 390 and 1440');
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0, evidence }, null, 2));
} catch (error) {
  const context = ws ? await evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(0,900)})').catch(() => null) : null;
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, context }, null, 2));
  process.exitCode = 1;
} finally {
  closing = true;
  try { await call('Browser.close'); } catch {}
  ws?.close();
  if (chrome.exitCode === null) await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-customer-language-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
