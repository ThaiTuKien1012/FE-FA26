// Browser fixture for customer flows: checkout dialog, sign-in from a combo, the shared header, and a cart after sign-out.
// Start Vite, then: node --import tsx tests/customer-ux.browser.mjs (PASPM_TEST_ORIGIN, CUSTOMER_TEST_CHROME).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { storefrontFixture, STOREFRONT_PRODUCT, STOREFRONT_SLUG, STOREFRONT_STORE } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-customer-ux-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cartPath = `/api/storefront/${STOREFRONT_SLUG}/cart`;
const unexpected = [], errors = [], cartWrites = [], checks = [];
let cartStatus = 200;
const lines = Array.from({ length: 12 }, (_, index) => ({ itemId: index + 1, productId: 900 + index, name: `Fixture item ${index + 1}`, imageUrl: null,
  unit: 'item', quantity: 1, unitPrice: 10000, lineTotal: 10000, state: 'AVAILABLE' }));
let cartLines = [];
const cart = () => ({ cartId: 31, store: STOREFRONT_STORE, version: 1, currency: 'VND', updatedAt: null, items: cartLines, subtotal: cartLines.length * 10000 });
const bundle = { type: 'BUNDLE', blockNo: 1, startPosition: 0, bundleKey: 'fixture-opaque-bundle',
  products: [STOREFRONT_PRODUCT, { ...STOREFRONT_PRODUCT, productId: 502, name: 'Fixture bread' }] };

let ws, id = 0;
const pending = new Map();
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => { pending.delete(n); reject(new Error('CDP timeout: ' + method)); }, 15000);
  pending.set(n, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async expression => {
  const value = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
  return value.result?.value;
};
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await evaluate(expression)) return; await sleep(40); }
  const details = await evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(0,1500)})');
  throw new Error('UI timeout: ' + label + ' ' + JSON.stringify({ details, unexpected }));
}
const where = () => evaluate('location.pathname + location.search');
const size = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
const button = text => `[...document.querySelectorAll('button')].find(b => b.innerText.trim() === ${JSON.stringify(text)})`;

async function respond({ requestId, request }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  let status = 200, body, front;
  if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/refresh') body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  else if (url.pathname === cartPath && request.method === 'GET') { status = cartStatus; body = cartStatus === 200 ? cart() : { error: 'Authentication required' }; }
  else if (request.method === 'GET' && [cartPath + '/category-shelf', cartPath + '/related-products'].includes(url.pathname)) body = [];
  else if (url.pathname.startsWith(cartPath)) { cartWrites.push(`${request.method} ${url.pathname}`); body = cart(); }
  else if (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/checkout/quotes` && request.method === 'POST') body = { quoteId: 6, cartVersion: 1,
    expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), currency: 'VND', savings: 0, subtotal: 120000, totalAmount: 120000,
    items: cartLines.map(line => ({ productId: line.productId, name: line.name, quantity: 1, unitPrice: 10000, discountAmount: 0, lineTotal: 10000 })) };
  else if (front = storefrontFixture(url.pathname, request.method)) {
    status = front.status; body = front.body;
    if (url.pathname.endsWith('/home')) body = { ...body, fallbackType: null, campaignName: 'Fixture campaign', zones: [{ name: 'BUNDLE', placements: [bundle] }] };
  }
  else { unexpected.push(`${request.method} ${url.pathname}`); status = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return call('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' },
    ...(url.pathname.startsWith('/api/auth/') ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : [])],
    body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

async function signOutLocally() {
  await evaluate('localStorage.clear(); sessionStorage.clear()');
  await call('Network.clearBrowserCookies');
}
async function signInThroughForm() {
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await evaluate(`(()=>{for(const [id,value] of [['identifier','fixture@example.invalid'],['passcode','Fixture-password-2026!']]){
    const input=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('#identifier').closest('form').requestSubmit();})()`);
}

try {
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) { const p = pending.get(message.id); if (!p) return; pending.delete(message.id); message.error ? p.reject(new Error(message.error.message)) : p.resolve(message.result); }
    else if (message.method === 'Fetch.requestPaused') respond(message.params).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); });
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  });
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable');
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await size(390, 844);

  // Guest on a combo -> sign in -> the same combo, and nothing is added to the cart.
  const combo = `/storefront?store=${STOREFRONT_SLUG}&bundle=1`;
  await call('Page.navigate', { url: origin + combo });
  await until(`!!(${button('Sign in to add combo')})`, 'guest combo page');
  await evaluate(`${button('Sign in to add combo')}.click()`);
  await until('location.pathname === "/login"', 'login from combo');
  assert.equal(await where(), `/login?returnStore=${STOREFRONT_SLUG}&returnBundle=1`);
  await signInThroughForm();
  await until(`location.pathname + location.search === ${JSON.stringify(combo)} && !!(${button('Add combo to cart')})`, 'back on the same combo');
  assert.deepEqual(cartWrites, [], 'signing in adds nothing to the cart');
  checks.push('Sign-in from a combo returns to the same combo without a cart write');

  await signOutLocally();
  await call('Page.navigate', { url: origin + `/login?returnStore=${STOREFRONT_SLUG}&returnBundle=https%3A%2F%2Fevil.invalid` });
  await signInThroughForm();
  await until(`location.origin === ${JSON.stringify(origin)} && location.pathname === "/customer-home"`, 'unsafe return is ignored');
  checks.push('An unsafe combo return falls back to the Store home');

  // The checkout total and confirm button are on screen without scrolling; items and contact fields scroll together.
  cartLines = lines;
  await call('Page.navigate', { url: origin + `/cart?store=${STOREFRONT_SLUG}` });
  await until('!!document.querySelector(".customer-checkout-open:not([disabled])")', 'checkout available');
  await evaluate('document.querySelector(".customer-checkout-open").click()');
  await until('!!document.querySelector("dialog[open] .customer-checkout-confirm")', 'checkout dialog');
  for (const [width, height] of [[390, 844], [390, 667], [390, 390], [768, 1024], [1280, 680], [1280, 800]]) {
    await size(width, height); await sleep(250);
    if (height === 390) {
      await evaluate('document.querySelector(".checkout-contact [name=phone]").focus()');
      await until(`(() => {
        const input = document.activeElement, rect = input.getBoundingClientRect();
        return input.name === 'phone' && document.elementFromPoint(rect.x + 10, rect.y + 10) === input;
      })()`, 'phone visible with reduced keyboard viewport');
    }
    const state = await evaluate(`(() => {
      const dialog = document.querySelector('dialog[open]'), body = dialog.querySelector('.customer-checkout-body');
      const inside = element => { const r = element.getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return r.top >= 0 && r.bottom <= innerHeight && element.contains(hit); };
      return { confirm: inside(dialog.querySelector('.customer-checkout-confirm')), total: inside(dialog.querySelector('.customer-checkout-grand-total strong')),
        listScrolls: body.scrollHeight > body.clientHeight + 1, listHeight: body.clientHeight, dialogScrolls: dialog.scrollHeight > dialog.clientHeight + 1 };
    })()`);
    assert.deepEqual({ ...state, listHeight: state.listHeight >= 100 }, { confirm: true, total: true, listScrolls: true, listHeight: true, dialogScrolls: false }, `checkout at ${width}x${height}: ${JSON.stringify(state)}`);
  }
  checks.push('Checkout total and Place order stay visible at 390x844, 390x667, 390x390, 1280x680, 768x1024 and 1280x800 with 12 items');

  // One header on every customer page: on a phone the Store and the search sit under the logo, cart and account.
  const headerState = () => evaluate(`(() => {
    const top = selector => Math.round(document.querySelector('.customer-header ' + selector).getBoundingClientRect().top);
    return { overflow: document.documentElement.scrollWidth - innerWidth, firstRow: Math.abs(top('.fm-logo') - top('.fm-header-actions')) <= 4,
      below: top('.customer-header-store') > top('.fm-logo') + 40 && top('.fm-search') > top('.customer-header-store') + 40,
      store: document.querySelector('select[aria-label="Current store"]').selectedOptions[0].textContent,
      topBar: Boolean(document.querySelector('.fm-topbar')), tagline: document.querySelector('.customer-header').innerText.includes('Retail Intelligence') };
  })()`);
  const header = { overflow: 0, firstRow: true, below: true, store: STOREFRONT_STORE.name, topBar: false, tagline: false };
  await size(390, 844);
  cartWrites.length = 0;
  await call('Page.navigate', { url: origin + `/cart?store=${STOREFRONT_SLUG}` });
  await until(`document.querySelector('select[aria-label="Current store"]')?.selectedOptions[0]?.textContent === ${JSON.stringify(STOREFRONT_STORE.name)}`, 'cart header');
  assert.deepEqual(await headerState(), header, 'cart header at 390');

  // Search typed on the cart opens the home results for it.
  const word = STOREFRONT_PRODUCT.name.split(' ').at(-1);
  await evaluate(`(() => { const input = document.querySelector('.customer-header input[type=search]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(word)});
    input.dispatchEvent(new Event('input', { bubbles: true })); input.form.requestSubmit(); })()`);
  await until(`location.pathname + location.search === ${JSON.stringify(`/customer-home?store=${STOREFRONT_SLUG}`)} && !!document.querySelector('#fm-products .fm-product')`, 'home results');
  assert.equal(await evaluate(`document.querySelector('.customer-header input[type=search]').value`), word);
  assert.equal(await evaluate(`document.querySelector('#fm-products .fm-product').innerText.includes(${JSON.stringify(STOREFRONT_PRODUCT.name)})`), true);
  assert.deepEqual(await headerState(), header, 'home header at 390');

  // Without one Store the header asks for one; choosing it opens that Store's home and writes no cart.
  await call('Page.navigate', { url: origin + '/cart' });
  await until(`document.querySelector('select[aria-label="Current store"]')?.options.length === 2`, 'all carts header');
  assert.equal((await headerState()).store, 'Choose a store');
  await evaluate(`(() => { const select = document.querySelector('select[aria-label="Current store"]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(STOREFRONT_SLUG)});
    select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(`location.pathname + location.search === ${JSON.stringify(`/customer-home?store=${STOREFRONT_SLUG}`)}`, 'chosen Store home');

  // A customer's Profile uses the same header, not the staff shell.
  await evaluate(`document.querySelector('.customer-header button[aria-label="Account menu"]').click()`);
  await evaluate(`${button('Profile & Security')}.click()`);
  await until('location.pathname === "/profile" && !!document.querySelector(".profile-page")', 'customer Profile');
  await until(`document.querySelector('select[aria-label="Current store"]')?.value === ${JSON.stringify(STOREFRONT_SLUG)}`, 'Profile keeps the Store');
  assert.equal(await evaluate('!document.querySelector("aside")'), true, 'No staff sidebar for a customer');
  assert.deepEqual(await headerState(), header, 'Profile header at 390');
  assert.deepEqual(cartWrites, [], 'the header writes no cart');
  checks.push('One header on cart, home and Profile; search and Store choice open the Store home without a cart write');

  // The cart was empty, then the session stops working: ask to sign in, do not call the cart empty.
  await size(390, 844);
  cartLines = [];
  await call('Page.navigate', { url: origin + `/cart?store=${STOREFRONT_SLUG}` });
  await until('document.body.innerText.includes("Your cart is empty.")', 'signed-in empty cart still says empty');
  cartStatus = 401;
  // An empty cart has no Refresh button on screen. The customer taps the cart in the header, which reads it again.
  await evaluate(`document.querySelector('.customer-header button[aria-label="Open cart (0)"]').click()`);
  await until('!!document.querySelector(".customer-cart-signin")', 'sign-in prompt after 401');
  await evaluate(`document.querySelector('dialog[open] button[aria-label="Close cart"]')?.click()`);
  const text = await evaluate('document.querySelector("main").innerText');
  assert.match(text, /Sign in to view your cart/);
  assert.doesNotMatch(text, /cart is empty/i);
  checks.push('A signed-out cart asks to sign in instead of saying it is empty');

  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks }, null, 2) + '\n');
  ws.close();
} catch (error) {
  process.stdout.write(JSON.stringify({ result: 'FAIL', error: String(error.stack || error), checks, unexpected, errors }, null, 2) + '\n');
  process.exitCode = 1;
} finally {
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
