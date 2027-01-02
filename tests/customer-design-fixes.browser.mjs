// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN) and CUSTOMER_TEST_CHROME set to Chrome's executable.
// Browser fixture for the look of the customer pages: home without a Store, combo heading, contrast, order list,
// product description, and the Checkout button of the cart and the order review.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-design-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let id = 0, ws;
const pending = new Map(), errors = [], unexpected = [], failures = [];
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const key = ++id;
  const timer = setTimeout(() => { pending.delete(key); reject(new Error('CDP timeout: ' + method)); }, 15000);
  pending.set(key, { resolve, reject, timer });
  ws.send(JSON.stringify({ id: key, method, params }));
});
const evaluate = async expression => {
  const value = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (value.exceptionDetails) throw new Error(value.exceptionDetails.exception?.description || value.exceptionDetails.text);
  return value.result?.value;
};
const check = (ok, label) => { if (!ok) failures.push(label); };

// Fictional data.
const store = { storeSlug: 'demo-a', name: 'Grove Market', industry: 'FOOD_BEVERAGE', iconUrl: null, bannerUrl: null, productCount: 3 };
const product = (productId, name, availability = 'AVAILABLE', description = null) => ({ productId, name, description, imageUrl: null,
  unit: 'loaf', sellingPrice: 42000, category: { categoryId: 1, name: 'Food' }, availability });
const products = [product(11, 'Bread', 'AVAILABLE', 'Sample tasting notes from the team. '.repeat(70)), product(12, 'Butter', 'AVAILABLE', 'Keep dry.'), product(13, 'Jam', 'OUT_OF_STOCK')];
const combo = (blockNo, ids) => ({ type: 'BUNDLE', blockNo, startPosition: blockNo, bundleKey: 'combo-' + blockNo, products: ids.map(key => products[key]) });
const states = ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED', 'EXPIRED'];
const order = n => ({ orderId: 40 - n, version: 1, paymentMethod: 'PAY_AT_PICKUP', fulfillmentStatus: states[n % 7], paymentStatus: states[n % 7] === 'COMPLETED' ? 'PAID' : 'UNPAID',
  totalAmount: 42000, createdAt: '2026-12-30T03:00:00Z', expiresAt: new Date(Date.now() + 900_000).toISOString() });
let storesStatus = 200, storeRows = [store], cartCount = 1;
let homeDelay = 0, detail = null; // `detail` replaces the answers about one order.
const bannerPath = '/fixture-banner.svg'; // 1600 x 600, like the banners Stores upload.
const banner = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="600"><rect width="1600" height="600" fill="#2b7a5b"/></svg>';
const cart = () => ({ cartId: 1, store, version: 1, currency: 'VND', updatedAt: null, savings: 4200, subtotal: cartCount * 42000 - 4200,
  items: Array.from({ length: cartCount }, (_, n) => ({ itemId: n + 1, productId: 11 + n, name: 'Product ' + (n + 1), imageUrl: null, unit: 'loaf', quantity: 1,
    unitPrice: 42000, discountAmount: n ? 0 : 4200, lineTotal: n ? 42000 : 37800, state: 'AVAILABLE' })) });

async function respond({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname, prefix = '/api/storefront/demo-a';
  if (path === bannerPath) return call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }], body: Buffer.from(banner).toString('base64') });
  if (!path.startsWith('/api/')) return call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  let status = 200, body;
  if (path === prefix + '/home' && homeDelay) await sleep(homeDelay);
  if (path === '/api/auth/login' || path === '/api/auth/refresh') body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (path === '/api/auth/me') body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/storefront/stores') { status = storesStatus; body = status === 200 ? storeRows : { error: 'down' }; }
  else if (path === prefix + '/home') body = { store, campaignName: 'Fixture', fallbackType: null, catalog: [], highlights: [],
    zones: [{ name: 'BUNDLE', placements: [combo(1, [0, 1]), combo(2, [0, 2]), combo(3, [1, 0])] }] };
  else if (path === prefix + '/products') body = { items: products, page: 0, pageSize: Number(url.searchParams.get('pageSize')) || 20, totalElements: 3 };
  else if (/^\/api\/storefront\/(demo-a|gone)\/(category-shelves|(cart|products\/\d+)\/(category-shelf|related-products))$/.test(path)) body = [];
  else if (path.startsWith(prefix + '/products/')) body = products.find(item => path.endsWith('/' + item.productId));
  else if (path === prefix + '/cart') body = cart();
  else if (path === prefix + '/interactions') body = {};
  else if (path === prefix + '/checkout/payment-methods') body = ['PAY_AT_PICKUP', 'SEPAY_TRANSFER'];
  else if (path === prefix + '/checkout/quotes') body = { quoteId: 101, cartVersion: 1, expiresAt: new Date(Date.now() + 300_000).toISOString(), currency: 'VND',
    items: [{ productId: 11, name: 'Bread', quantity: 1, unitPrice: 42000, discountAmount: 0, lineTotal: 42000 }], subtotal: 42000, savings: 0, totalAmount: 42000 };
  else if (path === prefix + '/checkout/orders') body = Number(url.searchParams.get('page')) ? [] : Array.from({ length: 20 }, (_, n) => order(n));
  else if (detail && path.includes(`/checkout/orders/${detail.orderId}`)) body = await detail.answer(path.endsWith('/payment'), body);
  else if (/\/checkout\/orders\/\d+$/.test(path)) body = { ...order(40 - Number(path.split('/').pop())), currency: 'VND', subtotal: 42000, savings: 0, paidAmount: 0, contact: null,
    items: [{ productId: 11, name: 'Bread', quantity: 1, unitPrice: 42000, discountAmount: 0, lineTotal: 42000 }] };
  else if (/\/checkout\/orders\/\d+\/payment$/.test(path)) { const row = order(40 - Number(path.split('/').at(-2)));
    body = { orderId: row.orderId, paymentMethod: row.paymentMethod, paymentStatus: row.paymentStatus, fulfillmentStatus: row.fulfillmentStatus, attemptStatus: null, qrUrl: null,
      bankCode: null, accountNumber: null, accountName: null, amount: 42000, transferDescription: null, transferReference: null, createdAt: null, expiresAt: null }; }
  if (request.method === 'GET' && path === '/api/notifications/unread-count') body = { unreadCount: 0 }; // the bell
  if (body === undefined) { unexpected.push(`${request.method} ${path}`); status = 500; body = {}; }
  return call('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' },
    ...(path.startsWith('/api/auth/') ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : [])], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

async function until(expression, label) {
  for (const end = Date.now() + 12000; Date.now() < end; await sleep(40)) if (await evaluate(expression)) return;
  throw new Error(`UI timeout: ${label} ${JSON.stringify({ unexpected, at: await evaluate('location.href'), text: await evaluate('document.body.innerText.slice(0, 500)') })}`);
}
const size = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
const go = async (path, ready) => { await call('Page.navigate', { url: origin + path }); await until(ready, path); await sleep(150); };
// WCAG contrast of the text colour on the nearest filled background.
const contrast = element => evaluate(`((element) => {
  const parts = color => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = color; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
  const light = color => { const [r, g, b] = parts(color).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05; };
  let back = element;
  while (back && parts(getComputedStyle(back).backgroundColor)[3] === 0) back = back.parentElement;
  const a = light(getComputedStyle(element).color), b = back ? light(getComputedStyle(back).backgroundColor) : 1.05;
  return Math.round(Math.max(a, b) / Math.min(a, b) * 100) / 100;
})(${element})`);
const firstCard = '!!document.querySelector("#fm-products .fm-product")';

/** The Stores cannot be loaded, or the Store does not exist: one small state, without empty space. */
async function homeWithoutStore() {
  const shape = () => evaluate(`(() => {
    const main = document.querySelector('#fm-main'), title = main.querySelector('h1');
    return { title: title?.innerText.trim() ?? '', hero: !!main.querySelector('.freshora-hero'), view: main.innerText.includes('View products'),
      height: Math.round(main.getBoundingClientRect().height), alert: main.querySelector('[role=alert]')?.innerText ?? '',
      retry: [...main.querySelectorAll('button')].filter(b => b.innerText.trim() === 'Try again' && b.getBoundingClientRect().height >= 44).length };
  })()`);
  for (const [width, height] of [[390, 844], [1280, 680]]) {
    await size(width, height);
    storesStatus = 503;
    await go('/customer-home?store=demo-a', 'document.body.innerText.includes("We could not load the stores right now.")');
    const failed = await shape();
    check(failed.title && !failed.hero && !failed.view && failed.retry === 1 && failed.alert && failed.height <= 360, `home without Stores at ${width}: ${JSON.stringify(failed)}`);
    storesStatus = 200;
    await evaluate('[...document.querySelectorAll("#fm-main button")].find(b => b.innerText.trim() === "Try again").click()');
    await until(`${firstCard} && document.querySelector('#home-title')?.textContent === 'Grove Market'`, 'home after Try again');
    await go('/customer-home?store=gone', 'document.body.innerText.includes("Store not found")');
    const gone = await shape();
    check(gone.title === 'Store not found' && !gone.hero && gone.height <= 360, `home of an unknown Store at ${width}: ${JSON.stringify(gone)}`);
  }
}

/** With no open Store at all, a Store link shows the small state and nothing under it. */
async function noOpenStore() {
  storeRows = [];
  for (const [width, height] of [[390, 844], [1280, 680]]) {
    await size(width, height);
    await go('/customer-home?store=gone', 'document.body.innerText.includes("Store not found")');
    await sleep(400);
    const shown = await evaluate(`({ states: document.querySelectorAll('#fm-main .customer-empty-state').length,
      sections: document.querySelectorAll('#fm-main section').length, height: Math.round(document.querySelector('#fm-main').getBoundingClientRect().height) })`);
    check(shown.states === 1 && !shown.sections && shown.height <= 360, `a Store link with no open Store at ${width}: ${JSON.stringify(shown)}`);
  }
  storeRows = [store];
}

/** A wide banner is shown whole and large on a phone, and loading keeps the place of the whole introduction. */
async function phoneBanner() {
  const hero = () => evaluate(`(() => { const box = document.querySelector('.freshora-hero'), image = box.querySelector('img'), button = box.querySelector('.freshora-primary-button').getBoundingClientRect(),
    title = box.querySelector('h1'), r = image?.getBoundingClientRect(), scale = r ? Math.min(r.width / image.naturalWidth, r.height / image.naturalHeight) : 0;
    return { bottom: Math.round(box.getBoundingClientRect().bottom), wide: Math.round(image?.naturalWidth * scale), high: Math.round(image?.naturalHeight * scale),
      apart: !r || r.bottom <= title.getBoundingClientRect().top + 1 || r.left >= button.right, name: title.innerText, title: title.scrollWidth <= title.clientWidth,
      button: button.height >= 44 && button.right <= innerWidth && button.bottom <= innerHeight }; })()`);
  for (const bannerUrl of [bannerPath, null]) for (const width of [320, 390, 600]) {
    storeRows = [{ ...store, bannerUrl }];
    await size(width, 844);
    homeDelay = 700;
    await go('/customer-home?store=demo-a', '!!document.querySelector(".freshora-hero[aria-busy=true]")');
    const loading = await hero();
    check(await evaluate('getComputedStyle(document.querySelector(".customer-footer")).display') === 'none', `footer hidden while the home loads at ${width}`);
    await until('document.querySelector(".freshora-hero")?.getAttribute("aria-busy") === "false" && document.querySelector(".freshora-hero img")?.naturalWidth > 0', 'home with a banner');
    homeDelay = 0;
    await sleep(150);
    const loaded = await hero();
    check(await evaluate('document.querySelector(".customer-footer").getBoundingClientRect().height > 0'), `footer shown after loading at ${width}`);
    check(Math.abs(loaded.bottom - loading.bottom) <= 2, `introduction moved at ${width}: ${loading.bottom} to ${loaded.bottom}`);
    check(loaded.apart && loaded.title && loaded.button && loaded.name === 'Grove Market' && (!bannerUrl || loaded.wide >= (width - 40) * .9), `banner at ${width}: ${JSON.stringify(loaded)}`);
  }
  storeRows = [store];
}

async function homeContrast() {
  await size(1280, 680);
  await go('/customer-home?store=demo-a', '!!document.querySelector("#fm-bundles .customer-reco-note")');
  for (const [industry, tint] of Object.entries({ FOOD_BEVERAGE: '#e6f4d7', COSMETICS: '#f9e6ec', FASHION: '#ebe7f5', ELECTRONICS: '#e2eef8', HOUSEHOLD: '#f8ecd9', OTHER: '#e6f1ef' })) {
    await evaluate(`document.querySelector('.customer-home').style.setProperty('--shop-tint', '${tint}')`);
    const ratio = await contrast('document.querySelector("#fm-bundles .customer-reco-note")');
    check(ratio >= 4.5, `stock note on ${industry}: ${ratio}`);
  }
  const ratio = await contrast(`(() => { const link = document.querySelector('.freshora-nav-links > a').cloneNode(true); link.className = 'freshora-hot-sale-link'; document.querySelector('.freshora-nav-links').append(link); return link; })()`);
  check(ratio >= 4.5, `On sale: ${ratio}`);
}

async function comboHeading() {
  for (const width of [320, 360, 375, 390, 430]) {
    await size(width, 844);
    await go('/storefront?store=demo-a&bundle=1', '!!document.querySelector(".customer-combo-more-heading > button")');
    for (const longer of [false, true]) {
      if (longer) await evaluate(`(() => { const grow = (selector, text) => document.querySelector(selector).firstChild.data = text;
        grow('.customer-combo-more-heading > button', 'Explore this store now '); grow('#customer-combo-more-title', 'More combos you can buy from this store'); })()`);
      const over = await evaluate('document.documentElement.scrollWidth') - width; // A phone's innerWidth grows with wide content.
      check(over <= 0, `combo page ${longer ? 'with longer texts ' : ''}at ${width}: ${over}px too wide`);
    }
  }
}

async function description() {
  for (const width of [390, 1280]) {
    await size(width, 844);
    const fold = () => evaluate(`(() => { const box = document.querySelector('#description-copy'), style = getComputedStyle(box);
      return { faded: (style.maskImage || style.webkitMaskImage) !== 'none', cut: box.scrollHeight > box.clientHeight + 1, more: box.nextElementSibling?.innerText ?? '' }; })()`);
    await go('/product/11?store=demo-a', '!!document.querySelector("#description-copy + button")');
    assert.deepEqual({ ...await fold(), faded: null }, { faded: null, cut: true, more: 'Show more' });
    check((await fold()).faded, `long description fades out at ${width}`);
    await evaluate('document.querySelector("#description-copy + button").click()');
    await sleep(100);
    const open = await fold();
    check(!open.faded && !open.cut && open.more === 'Show less', `unfolded description at ${width}: ${JSON.stringify(open)}`);
    await go('/product/12?store=demo-a', 'document.querySelector("#description-copy")?.innerText.includes("Keep dry.")');
    const short = await fold();
    check(!short.faded && !short.cut && !short.more, `short description at ${width}: ${JSON.stringify(short)}`);
  }
}

async function orderPage() {
  const list = `[...document.querySelectorAll('.customer-orders-list, .customer-orders-history')].find(box => box.scrollHeight > box.clientHeight + 1)`;
  for (const [width, height] of [[900, 680], [1024, 680], [1280, 680], [1440, 780]]) {
    await size(width, height);
    await go('/orders?store=demo-a', 'document.querySelectorAll(".customer-orders-row").length === 20 && !!document.querySelector(".customer-orders-details")');
    const cards = () => evaluate(`(() => { const box = ${list}.getBoundingClientRect(); return [...document.querySelectorAll('.customer-orders-row')].map(row => row.getBoundingClientRect())
      .filter(row => row.bottom > box.top + 1 && row.top < box.bottom - 1).map(row => ({ cut: row.top < box.top - 0.5 || row.bottom > box.bottom + 0.5, onScreen: row.bottom <= innerHeight })); })()`);
    const first = await cards();
    check(first.filter(row => !row.cut && row.onScreen).length >= (width < 1200 ? 3 : 4), `${first.filter(row => !row.cut && row.onScreen).length} whole orders on screen at ${width}x${height}, card heights ${await evaluate("[...new Set([...document.querySelectorAll(\".customer-orders-row\")].map(row => Math.round(row.getBoundingClientRect().height)))].join()")}`);
    for (const to of [0, 150, 777, 99999]) {
      await evaluate(`${list}.scrollTo({ top: ${to}, behavior: 'instant' })`);
      await sleep(200);
      check((await cards()).every(row => !row.cut), `no cut order card at ${width}x${height} after scrolling to ${to}`);
    }
  }
  const labels = await evaluate(`[...document.querySelectorAll('.customer-orders-row-status > div:first-child dd')].slice(0, 7).map(label => label.innerText.trim())`);
  assert.deepEqual(labels, ['Order placed', 'Confirmed', 'Preparing', 'Ready for pickup', 'Completed', 'Cancelled', 'Expired'], 'the present words');
  const colours = [];
  for (let n = 0; n < 7; n++) {
    const label = `document.querySelectorAll('.customer-orders-row-status > div:first-child dd')[${n}]`;
    const ratio = await contrast(label);
    check(ratio >= 4.5, `${labels[n]} label: ${ratio}`);
    colours.push(await evaluate(`getComputedStyle(${label}).backgroundColor`));
  }
  const [waiting, confirmed, preparing, ready, completed, cancelled, expired] = colours;
  check(new Set([waiting, confirmed, ready, cancelled]).size === 4 && !colours.includes('rgba(0, 0, 0, 0)') && confirmed === preparing && ready === completed && cancelled === expired,
    `one label colour per kind of status: ${colours.join(' ')}`);
  check(await evaluate('getComputedStyle(document.querySelector("h1")).color') === 'rgb(6, 73, 77)', 'title colour');
  check(await evaluate('document.querySelector("h1").nextElementSibling?.innerText') === 'Grove Market', 'Store name under the title');
  await go('/orders?store=demo-a&order=37', 'document.querySelectorAll(".order-progress li").length === 4');
  const ticks = await evaluate('[...document.querySelectorAll(".order-progress li")].map(step => step.querySelectorAll("svg[aria-hidden=true]").length)');
  check(JSON.stringify(ticks) === '[1,1,1,0]', `ticks for a ready order: ${ticks}`);
}

/** The backend closes an order that is past its time only when its payment is read, so one press must read the payment first. */
async function expiredOrder() {
  await size(390, 844);
  for (const paymentMethod of ['PAY_AT_PICKUP', 'SEPAY_TRANSFER']) {
    let late = false, closed = false;
    const row = () => ({ ...order(0), orderId: 40, paymentMethod, version: closed ? 2 : 1, fulfillmentStatus: closed ? 'EXPIRED' : 'PENDING_PAYMENT', paymentStatus: 'UNPAID',
      expiresAt: new Date(Date.now() + (late ? -1000 : 900_000)).toISOString() });
    detail = { orderId: 40, answer: async payment => {
      if (!payment) return { ...row(), currency: 'VND', subtotal: 42000, savings: 0, paidAmount: 0, contact: null, items: [{ productId: 11, name: 'Bread', quantity: 1, unitPrice: 42000, discountAmount: 0, lineTotal: 42000 }] };
      if (late) { await sleep(250); closed = true; }
      const now = row();
      return { orderId: 40, paymentMethod, paymentStatus: 'UNPAID', fulfillmentStatus: now.fulfillmentStatus, attemptStatus: paymentMethod === 'SEPAY_TRANSFER' ? (closed ? 'EXPIRED' : 'PENDING') : null,
        qrUrl: null, bankCode: 'MB', accountNumber: '0000000000', accountName: 'DEMO', amount: 42000, transferDescription: 'DEMO40', transferReference: 'DEMO40', createdAt: null, expiresAt: now.expiresAt };
    } };
    await go('/orders?store=demo-a&order=40', '[...document.querySelectorAll("button")].some(b => b.innerText.trim() === "Refresh status" && !b.disabled)');
    await sleep(300);
    if (paymentMethod === 'PAY_AT_PICKUP') {
      const text = await evaluate('document.querySelector(".customer-orders-details").innerText');
      assert.match(text, /The store needs to accept your order before .+\. We will tell you when it is ready\. Pay when you collect it\./);
      assert.doesNotMatch(text, /Collect it before/);
    }
    late = true;
    await evaluate('[...document.querySelectorAll("button")].find(b => b.innerText.trim() === "Refresh status").click()');
    await sleep(1800);
    const label = await evaluate('document.querySelector(".customer-orders-detail-stats [data-order-status]")?.innerText ?? ""');
    const link = await evaluate(`document.querySelector('.customer-orders-details a[href*="customer-home"]')?.getAttribute("href")`);
    assert.equal(link, '/customer-home?store=demo-a');
    assert.match(await evaluate('document.querySelector(".customer-orders-details").innerText'), /The items are no longer held/);
    check(label === 'Expired', `one press on an expired ${paymentMethod} order shows: ${label}`);
  }
  detail = null;
}

/** An answer that carries an older version of an order must not take the list back. */
async function olderAnswer() {
  await size(1280, 680);
  let version = 3;
  const answer = status => ({ ...order(0), orderId: 40, version, fulfillmentStatus: status, currency: 'VND', subtotal: 42000, savings: 0, paidAmount: 0, contact: null, items: [] });
  detail = { orderId: 40, answer: async payment => payment ? { orderId: 40, paymentMethod: 'PAY_AT_PICKUP', paymentStatus: 'UNPAID', fulfillmentStatus: null, attemptStatus: null } : answer(version === 3 ? 'READY' : 'CONFIRMED') };
  const first = '[...document.querySelectorAll(".customer-orders-row")].find(row => row.innerText.includes("#40"))?.querySelector("dd").innerText';
  await go('/orders?store=demo-a&order=40', `!!document.querySelector(".customer-orders-details") && ${first} === "Ready for pickup"`);
  version = 2;
  await evaluate('[...document.querySelectorAll("button")].find(b => b.innerText.trim() === "Refresh status").click()');
  await until('[...document.querySelectorAll(".customer-orders-details dd")].some(dd => dd.innerText === "Confirmed")', 'the older answer arrived');
  await sleep(100);
  check(await evaluate(first) === 'Ready for pickup', `the list after an older answer: ${await evaluate(first)}`);
  detail = null;
}

async function checkoutButtons() {
  for (cartCount of [1, 3]) {
    await size(1280, 680);
    await go('/cart?store=demo-a', '!!document.querySelector(".customer-checkout-open:not([disabled])") && !!document.querySelector(".customer-cart-payment-preview li")');
    const state = await evaluate(`(() => { const shown = s => { const r = document.querySelector(s).getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; };
      return { scroll: scrollY, bottom: Math.round(document.querySelector('.customer-checkout-open').getBoundingClientRect().bottom), total: shown('.customer-cart-subtotal'),
        note: shown('.customer-cart-summary-note'), payment: shown('.customer-cart-payment-preview'), methods: document.querySelectorAll('.customer-cart-payment-preview li').length }; })()`);
    check(state.scroll === 0 && state.bottom <= 672 && state.total && state.note && state.payment && state.methods === 2, `cart with ${cartCount} at 1280x680: ${JSON.stringify(state)}`);
  }
  await size(320, 568);
  await evaluate('document.querySelector(".customer-checkout-open").click()');
  await until('!!document.querySelector("dialog[open] .customer-checkout-confirm:not([disabled])")', 'order review');
  for (const [back, place] of [['Back to cart', 'Place order '], ['Back to your cart', 'Place this order ']]) {
    const buttons = await evaluate(`(() => [...document.querySelectorAll('.customer-checkout-actions button')].map((button, n) => {
      const text = [...button.childNodes].find(node => node.nodeType === 3 && node.data.trim());
      text.data = ${JSON.stringify([back, place])}[n];
      let broken = 0;
      for (const word of text.data.matchAll(/\\S+/g)) { const range = document.createRange(); range.setStart(text, word.index); range.setEnd(text, word.index + word[0].length); if (range.getClientRects().length > 1) broken++; }
      const r = button.getBoundingClientRect();
      return { broken, wide: button.scrollWidth - button.clientWidth, height: Math.round(r.height), inside: r.bottom <= innerHeight && r.right <= innerWidth, width: Math.round(r.width) };
    }))()`);
    check(buttons.every(b => !b.broken && b.wide <= 0 && b.inside && b.height >= 44 && b.height <= 70) && buttons[1].width >= 110, `"${place.trim()}" at 320x568: ${JSON.stringify(buttons)}`);
  }
}

try {
  const pageUrl = await waitForDevToolsPage(profile);
  ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data), waiting = pending.get(message.id);
    if (waiting) { pending.delete(message.id); clearTimeout(waiting.timer); message.error ? waiting.reject(new Error(message.error.message)) : waiting.resolve(message.result); }
    else if (message.method === 'Fetch.requestPaused') void respond(message.params).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); });
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  });
  await call('Page.enable'); await call('Runtime.enable');
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await homeWithoutStore();
  await noOpenStore();
  await phoneBanner();
  await homeContrast();
  await comboHeading();
  await description();
  await size(1280, 680);
  await go('/login?returnStore=demo-a&returnHome=1', '!!document.querySelector("#identifier")');
  await evaluate(`(() => { for (const [id, value] of [['identifier', 'fixture@example.invalid'], ['passcode', 'Fixture-password-2026!']]) { const input = document.getElementById(id);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }
    document.querySelector('#identifier').closest('form').requestSubmit(); })()`);
  await until('!!document.querySelector("[aria-label=\\"Account menu\\"]")', 'signed in');
  await orderPage();
  await expiredOrder();
  await olderAnswer();
  await checkoutButtons();
  assert.deepEqual(failures, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write('PASS: home without a Store, combo heading, contrast, order list, description and Checkout buttons.\n');
} finally {
  // Chrome closes itself first, so that nothing is still written to its profile.
  if (ws?.readyState === 1) ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
  await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(3000)]);
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
