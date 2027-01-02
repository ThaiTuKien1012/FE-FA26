// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN), CUSTOMER_TEST_CHROME set to Chrome's executable, and `node --import tsx`.
// Opens every customer page in English and Vietnamese at five sizes: no word of the other language, no cut or overlapping text,
// no sideways scroll. Then the switch itself: nothing reloads, nothing is asked from the server again, staff pages stay English.
// `--guest`, `--customer`, `--switch` and `--return` run one part. PASPM_LANGUAGE_PICTURES=<folder> also saves a picture of every view.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { messages } from '../src/i18n/messages.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const pictures = process.env.PASPM_LANGUAGE_PICTURES;
const only = process.argv.slice(2).filter(value => value.startsWith('--'));
const part = name => !only.length || only.includes('--' + name);
const profile = mkdtempSync(join(tmpdir(), 'paspm-language-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fonts = { real: 0, fallback: 0 };
const errors = [], unexpected = [], failures = new Set();
const check = (ok, label) => { if (!ok) failures.add(label); };

// ---- Fictional Store data. Every name has Vietnamese marks, so a cut or touching mark shows.
const picture = (name, color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#f4f1ea"/><rect x="95" y="60" width="210" height="280" rx="36" fill="${color}"/><text x="200" y="215" font-family="sans-serif" font-size="34" text-anchor="middle" fill="#fff">${name}</text></svg>`;
const files = {
  '/fixture/banner.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 600"><rect width="1600" height="600" fill="#2b7a5b"/><circle cx="1250" cy="300" r="220" fill="#bdf078"/></svg>',
  ...Object.fromEntries(['#b5552f', '#2f6e4c', '#8a6a1f', '#31588a', '#7b3f6b'].map((color, n) => [`/fixture/p${n}.svg`, picture('Mẫu ' + (n + 1), color)])),
};
const store = (storeSlug, name, industry, extra = {}) => ({ storeSlug, name, industry, iconUrl: null, bannerUrl: null, productCount: 8, ...extra });
const A = store('demo-a', 'Tiệm Cà phê Phố Huế', 'FOOD_BEVERAGE', { iconUrl: 'fixture/p1.svg', bannerUrl: 'fixture/banner.svg' });
const B = store('demo-b', 'Siêu thị Gia dụng Những Ngày Nắng', 'HOUSEHOLD');
const stores = [A, B, store('demo-c', 'Mỹ phẩm Hoa Sữa', 'COSMETICS'), store('demo-d', 'Áo dài Lụa Vạn Phúc', 'FASHION'), store('demo-e', 'Điện máy Sông Hồng', 'ELECTRONICS'), store('demo-f', 'Quà tặng Trống Đồng', 'OTHER')];
const categories = [{ categoryId: 1, name: 'Cà phê' }, { categoryId: 2, name: 'Bánh ngọt' }, { categoryId: 3, name: 'Đồ uống đóng chai' }];
const product = (productId, name, unit, sellingPrice, category, extra = {}) => ({ productId, name, description: null, imageUrl: `/fixture/p${productId % 5}.svg`, unit, sellingPrice,
  promotion: null, category: categories[category], availability: 'AVAILABLE', ...extra });
const offer = price => ({ referencePrice: price, discountAmount: price / 10, promotionalPrice: price * 0.9, startsAt: '2026-12-20T00:00:00Z', endsAt: '2027-12-31T16:59:00Z' });
const products = [
  product(11, 'Cà phê sữa đá Buôn Ma Thuột thượng hạng', 'Bottle', 42000, 0, { promotion: offer(42000), description: 'Hương vị đậm đà.\nBảo quản nơi khô ráo, thoáng mát.\n'.repeat(12) }),
  product(12, 'Bánh mì bơ tỏi phô mai', 'loaf', 35000, 1), product(13, 'Mứt dâu Đà Lạt', 'jar', 89000, 1, { availability: 'OUT_OF_STOCK' }),
  product(14, 'Trà ổi hồng', 'CAN', 18000, 2), product(15, 'Hạt điều rang muối', 'khay gỗ', 120000, 1, { imageUrl: null }), product(16, 'Sữa tươi tiệt trùng', 'box', 32000, 2, { promotion: offer(32000) }),
  product(17, 'Nước ép bưởi', 'bottle', 28000, 2), product(18, 'Cà phê rang xay nguyên chất', 'kg', 260000, 0),
];
const [coffee, bread, jam, tea, nuts, milk, juice, ground] = products;
const placement = (type, blockNo, list, extra = {}) => ({ type, blockNo, startPosition: blockNo, products: list, ...extra });
const placements = [placement('BUNDLE', 1, [coffee, bread], { bundleKey: 'combo-1', promotion: offer(77000) }), placement('BUNDLE', 2, [coffee, jam, tea], { bundleKey: 'combo-2' }),
  placement('EXPIRY', 3, [milk, juice]), placement('SEASONAL', 4, [tea]), placement('PROMOTION', 5, [coffee, milk]), placement('FBT', 6, [coffee, bread]), placement('CROSS_SELL', 7, [coffee, nuts], { anchorProductId: 11 })];
const home = one => ({ store: one, campaignName: null, fallbackType: one === A ? null : 'DEFAULT_CATALOG', personalisation: true,
  catalog: categories.map(category => ({ ...category, products: products.filter(item => item.category === category) })),
  highlights: one === A ? [] : [{ key: 'PUSH_PRIORITY', products: [milk, tea] }, { key: 'SEASONAL', products: [juice] }, { key: 'NEW_ARRIVALS', products: [ground, nuts] }],
  zones: one === A ? [...new Set(placements.map(item => item.type))].map(name => ({ name, placements: placements.filter(item => item.type === name) })) : [] });
const suggestions = signedIn => ({
  forYou: [
    { product: bread, level: 1, reason: 'Backend sentence 1', reasonType: 'BOUGHT_TOGETHER', reasonName: coffee.name },
    { product: nuts, level: 2, reason: 'Backend sentence 2', reasonType: 'STORE_PICK', reasonName: coffee.name },
    { product: tea, level: 3, reason: 'Backend sentence 3', reasonType: 'SAME_CATEGORY', reasonName: 'Đồ uống đóng chai' },
    { product: juice, level: 1, reason: 'Backend sentence 4', reasonType: 'BOUGHT_TOGETHER', reasonName: coffee.name, reasonCategory: 'Đồ uống đóng chai' }],
  buyAgain: signedIn ? [{ product: milk, level: 0, reason: 'Backend sentence 5', reasonType: 'BOUGHT_BEFORE', reasonCount: 1 }, { product: coffee, level: 0, reason: 'Backend sentence 6', reasonType: 'BOUGHT_BEFORE', reasonCount: 4 }] : [],
});
const contact = { fullName: 'Nguyễn Thị Hồng Ngữ', phone: '0912345678', email: 'khach.hang@example.invalid', note: 'Gọi trước khi đến giúp mình nhé' };
const line = (item, quantity, state = 'AVAILABLE', extra = {}) => ({ itemId: item.productId, productId: item.productId, name: item.name, imageUrl: item.imageUrl, unit: item.unit, quantity,
  unitPrice: item.sellingPrice, discountAmount: item.promotion ? item.sellingPrice / 10 : 0, lineTotal: item.sellingPrice * quantity * (item.promotion ? 0.9 : 1), state, ...extra });
let lines = [line(coffee, 2), line(bread, 1, 'AVAILABLE', { addedFromBundle: true })];
const cart = one => { const items = one === A ? lines : one === B ? [line(tea, 1)] : [];
  return { cartId: 9, store: one, version: 1, currency: 'VND', updatedAt: null, items, subtotal: items.some(item => item.state !== 'AVAILABLE') ? null : items.reduce((sum, item) => sum + item.lineTotal, 0), savings: items.length > 1 ? 8400 : 0 }; };
const soon = minutes => new Date(Date.now() + minutes * 60_000).toISOString();
// Every order state, and every state of a transfer.
const orders = [['PENDING_PAYMENT', 'UNPAID', 'SEPAY_TRANSFER'], ['CONFIRMED', 'UNPAID'], ['PREPARING', 'PAID', 'SEPAY_TRANSFER'], ['READY', 'UNPAID'], ['COMPLETED', 'PAID'], ['CANCELLED', 'UNPAID'], ['EXPIRED', 'UNPAID', 'SEPAY_TRANSFER'],
  ['CONFIRMED', 'REVIEW_REQUIRED', 'SEPAY_TRANSFER'], ['PENDING_PAYMENT', 'UNPAID']]
  .map(([fulfillmentStatus, paymentStatus, paymentMethod = 'PAY_AT_PICKUP'], n) => ({ orderId: 40 - n, version: 1, paymentMethod, fulfillmentStatus, paymentStatus, totalAmount: 110600, createdAt: '2026-12-30T03:00:00Z', expiresAt: soon(14) }));
const orderLines = [{ productId: 11, name: coffee.name, quantity: 2, unitPrice: 42000, discountAmount: 8400, lineTotal: 75600 }, { productId: 12, name: bread.name, quantity: 1, unitPrice: 35000, discountAmount: 0, lineTotal: 35000 }];
const transfer = row => ({ orderId: row.orderId, paymentMethod: row.paymentMethod, paymentStatus: row.paymentStatus, fulfillmentStatus: row.fulfillmentStatus,
  ...(row.paymentMethod === 'SEPAY_TRANSFER' ? { attemptStatus: row.paymentStatus === 'PAID' ? 'PAID' : row.paymentStatus === 'REVIEW_REQUIRED' ? 'MANUAL_REVIEW' : row.fulfillmentStatus === 'EXPIRED' ? 'EXPIRED' : 'PENDING', qrUrl: 'https://qr.sepay.vn/fixture.png',
    bankCode: 'MB', accountNumber: '0000000000', accountName: 'CONG TY MAU', amount: 110600, transferDescription: 'DEMO40', transferReference: 'DEMO40' }
    : { attemptStatus: null, qrUrl: null, bankCode: null, accountNumber: null, accountName: null, amount: null, transferDescription: null, transferReference: null }), createdAt: row.createdAt, expiresAt: row.expiresAt });
// Every event of a customer, and one that this version does not know: that one keeps the server's words.
const notices = [['PAYMENT_REQUIRED', 'Payment required', 'Please complete payment for order #40.'], ['ORDER_CREATED', 'Order placed', 'Your order #40 has been placed.'], ['ORDER_PREPARING', 'Preparing your order', 'The store is preparing order #40.'],
  ['ORDER_READY', 'Ready for pickup', 'Order #40 is ready for pickup.'], ['ORDER_COMPLETED', 'Order completed', 'Order #40 is complete.'], ['ORDER_CANCELLED', 'Order cancelled', 'Order #40 has been cancelled.'],
  ['ORDER_PAYMENT_SUCCEEDED', 'Payment successful', 'We received your payment for order #40.'], ['A_LATER_TYPE', 'Fixture news', 'Fixture news text']]
  .map(([type, title, message], n) => ({ notificationId: n + 1, type, title, message, entityType: 'ORDER', entityId: 40, storeId: 1, storeSlug: 'demo-a', isRead: n > 4, createdAt: soon(-[0, 5, 125, 1500, 1500, 9000, 9000, 9000][n]) }));
const storeData = ['Fixture news text', 'Fixture news', ...stores.map(item => item.name), ...categories.map(item => item.name), ...products.flatMap(item => [item.name, item.description]), 'khay gỗ', ...Object.values(contact), 'CONG TY MAU', 'DEMO40', 'MB', 'Khách Mẫu', 'KM', 'fixture@example.invalid']
  .filter(Boolean).flatMap(value => value.split('\n')).filter(Boolean).sort((a, b) => b.length - a.length);

// ---- The server. `role`, `broken` and `wait` change its answers.
let role = null, broken = {}, wait = {};
const roleUser = () => ({ userId: 12, name: 'Khách Mẫu', email: 'fixture@example.invalid', roleCode: role, storeId: role === 'END_CUSTOMER' || role === 'SYSTEM_ADMIN' ? null : 7, status: 'ACTIVE', emailVerified: true, hasPassword: true, googleLinked: false, createdAt: '2026-11-01T00:00:00Z' });
function answer(path, method, url) {
  if (broken[path]) return broken[path];
  if (path === '/api/auth/refresh') return role ? [200, { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' }] : [401, {}];
  if (path === '/api/auth/login') { if (!role) return [401, { error: 'x' }]; return [200, { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' }]; }
  if (path === '/api/auth/me' || path === '/api/users/me') return [200, roleUser()];
  if (path === '/api/auth/logout') return [200, {}];
  if (path === '/api/notifications/unread-count') return [200, { unreadCount: 5 }];
  if (path === '/api/notifications') return [200, { items: notices, page: 0, pageSize: 20, totalElements: 41 }];
  if (path === '/api/auth/register') return [202, { message: 'sent' }];
  if (path === '/api/auth/password-reset/request') return [202, { message: 'sent' }];
  if (path === '/api/storefront/stores') return [200, stores];
  const match = path.match(/^\/api\/storefront\/([\w-]+)(\/.*)$/);
  const one = match && stores.find(item => item.storeSlug === match[1]);
  if (match && !one) return [404, { error: 'x' }];
  const rest = match?.[2] ?? '';
  if (rest === '/home') return [200, home(one)];
  if (rest === '/products') return [200, { items: products, page: 0, pageSize: Number(url.searchParams.get('pageSize')) || 20, totalElements: products.length }];
  if (rest === '/category-shelves') return [200, categories.slice(0, 2).map(category => ({ ...category, type: 'CATEGORY', products: products.filter(item => item.category === category) }))];
  if (/^\/(cart|products\/\d+)\/category-shelf$/.test(rest)) return [200, rest.startsWith('/cart') ? [{ categoryId: null, name: null, type: 'CART', products: [juice, ground] }]
    : [{ categoryId: 1, name: 'Cà phê', type: 'MORE_IN', products: [ground, juice] }, { categoryId: null, name: null, type: 'MORE_FROM_STORE', products: [nuts, tea, milk] }]];
  if (/\/related-products$/.test(rest)) return [200, [tea, milk, nuts]];
  if (rest === '/suggestions') return [200, suggestions(role === 'END_CUSTOMER')];
  if (rest === '/interactions') return [202, {}];
  if (/^\/products\/\d+$/.test(rest)) { const item = products.find(row => rest.endsWith('/' + row.productId)); return item ? [200, item] : [404, { error: 'x' }]; }
  if (rest.startsWith('/cart/bundle')) return [200, { cart: cart(one), components: [{ productId: 11, requested: 1, added: 1 }, { productId: 12, requested: 1, added: 1 }] }];
  if (rest.startsWith('/cart') && method !== 'GET') return [200, cart(one)];
  if (rest === '/cart') return [200, cart(one)];
  if (rest === '/checkout/payment-methods') return [200, ['PAY_AT_PICKUP', 'SEPAY_TRANSFER']];
  if (rest === '/checkout/quotes') return [200, { quoteId: 101, cartVersion: 1, currency: 'VND', quotedAt: soon(0), expiresAt: soon(5), items: orderLines, subtotal: 110600, savings: 8400, totalAmount: 110600 }];
  if (rest === '/checkout/orders' && method === 'GET') return [200, url.searchParams.get('page') > 0 || one === B ? [] : orders];
  const order = orders.find(row => rest.startsWith('/checkout/orders/' + row.orderId));
  if (order && /\/orders\/\d+$/.test(rest)) return [200, { ...order, currency: 'VND', subtotal: 110600, savings: 8400, paidAmount: order.paymentStatus === 'PAID' ? 110600 : 0, contact, items: orderLines }];
  if (order && /payment/.test(rest)) return [200, transfer(order)];
  if (rest.startsWith('/checkout/orders/')) return [404, { error: 'x' }];
}

// ---- Chrome. Each tab is one connection to the same browser.
async function tab(url) {
  const ws = new WebSocket(url), waiting = new Map(), calls = [];
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let id = 0;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id, timer = setTimeout(() => { waiting.delete(key); reject(new Error('CDP timeout: ' + method)); }, 15000);
    waiting.set(key, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: key, method, params }));
  });
  async function respond({ requestId, request }) {
    const where = new URL(request.url), path = where.pathname;
    const send = (responseCode, type, text, extra = []) => call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: type }, ...extra], body: Buffer.from(text).toString('base64') });
    if (where.hostname === 'qr.sepay.vn') return send(200, 'image/svg+xml', picture('QR', '#14332c'));
    // The page's own font. Without network the fallback font is measured instead.
    if (/^fonts\.(googleapis|gstatic)\.com$/.test(where.hostname)) return call('Fetch.continueRequest', { requestId });
    if (where.origin !== origin) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
    if (files[path]) return send(200, 'image/svg+xml', files[path]);
    if (!path.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
    calls.push(request.method + ' ' + path);
    if (wait[path]) await sleep(wait[path]);
    const [status, body] = answer(path, request.method, where) ?? [];
    if (!status) unexpected.push(request.method + ' ' + path);
    return send(status ?? 500, 'application/json', JSON.stringify(body ?? {}), path.startsWith('/api/auth/') ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : []);
  }
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data), known = waiting.get(message.id);
    if (known) { waiting.delete(message.id); clearTimeout(known.timer); message.error ? known.reject(new Error(message.error.message)) : known.resolve(message.result); }
    else if (message.method === 'Fetch.requestPaused') void respond(message.params).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); });
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  });
  const evaluate = async expression => {
    const value = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (value.exceptionDetails) throw new Error((value.exceptionDetails.exception?.description || value.exceptionDetails.text) + '\n' + expression.slice(0, 300));
    return value.result?.value;
  };
  async function until(expression, label = expression) {
    for (const end = Date.now() + 12000; Date.now() < end; await sleep(40)) if (await evaluate(expression).catch(() => false)) return;
    throw new Error(`UI timeout: ${label} ${JSON.stringify({ unexpected, at: await evaluate('location.href'), text: await evaluate('document.body.innerText.slice(0, 600)') })}`);
  }
  await call('Page.enable'); await call('Runtime.enable'); await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  const size = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
  const go = async (path, ready) => { await evaluate('window.__old = 1'); await call('Page.navigate', { url: origin + path }); await until(`!window.__old && document.readyState === 'complete' && (${ready})`, path); };
  return { call, calls, evaluate, until, size, go, close: () => ws.close(), ws };
}
const has = selector => `!!document.querySelector(${JSON.stringify(selector)})`;
const text = (key, language = 'en') => messages[key][language === 'vi' ? 1 : 0];
const shows = (key, language) => `document.body.innerText.toLocaleLowerCase().includes(${JSON.stringify(text(key, language).toLocaleLowerCase())})`;
const press = (key, scope = 'document') => `(() => { const button = [...${scope}.querySelectorAll('button, a')].find(b => b.checkVisibility() && (b.innerText.trim() === ${JSON.stringify(text(key))} || b.getAttribute('aria-label') === ${JSON.stringify(text(key))})); if (!button) throw new Error('no button ${key}'); button.click(); })()`;
const fill = values => `(() => { for (const [selector, value] of ${JSON.stringify(Object.entries(values))}) { const input = document.querySelector(selector);
  Object.getOwnPropertyDescriptor(input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); } })()`;
/** The switch on the page: the button of that language, in whichever shape fits. */
const choose = language => `(() => { const button = [...document.querySelectorAll('.language-switch button')].filter(b => b.checkVisibility() && b.lang === '${language}').at(-1); if (!button) throw new Error('no switch to ${language}'); button.focus(); button.click(); })()`;

// ---- What one view must be.
const words = value => value.toLocaleLowerCase().match(/\p{L}+/gu) ?? [];
const forms = entry => typeof entry === 'string' ? [entry] : Object.values(entry);
const allowed = { vi: new Set([...Object.values(messages).flatMap(([, vi]) => forms(vi).flatMap(value => words(value.replace(/\{\w+\}/g, ' ')))), 'paspm', 'en', 'vi', 'english']) };
const VIETNAMESE = /[ăâđêôơưàảãạằẳẵặầẩẫậèẻẽẹềểễệìỉĩịòỏõọồổỗộờởỡợùủũụừửữựỳỷỹỵáấắéếíóốớúứý]/i;
const view = `(() => {
  const texts = [], problems = [], own = new Set(${JSON.stringify(storeData)});
  const hidden = element => { const box = element.getBoundingClientRect(), style = getComputedStyle(element); return box.width <= 2 || box.height <= 2 || style.clipPath.startsWith('inset') || style.opacity === '0'; };
  const open = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const short = element => element.tagName.toLowerCase() + '.' + String(element.className.baseVal ?? element.className).split(' ').slice(0, 2).join('.') + ' "' + element.innerText?.trim().slice(0, 50) + '"';
  for (const element of document.body.querySelectorAll('*')) {
    if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(element.tagName) || !element.checkVisibility({ visibilityProperty: true })) continue;
    for (const name of ['aria-label', 'placeholder', 'alt', 'title', 'aria-description', 'aria-roledescription', 'aria-valuetext']) if (element.hasAttribute(name)) texts.push(element.getAttribute(name));
    for (const pseudo of ['::before', '::after']) { const content = getComputedStyle(element, pseudo).content; if (/^"/.test(content)) texts.push(content); }
    const mine = [...element.childNodes].filter(node => node.nodeType === 3 && node.data.trim()).map(node => node.data.trim()).join(' ');
    if (!mine) continue;
    texts.push(mine);
    if (hidden(element) || element.tagName === 'OPTION' || element.closest('[aria-hidden=true]') || !open.contains(element)) continue;
    const style = getComputedStyle(element), cut = ['hidden', 'clip'].includes(style.overflowX);
    if ([...own].some(name => mine.includes(name)) && (style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none')) continue;
    if (cut && (element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 2)) problems.push('cut ' + short(element));
    const range = document.createRange(), rects = [...element.childNodes].filter(node => node.nodeType === 3 && node.data.trim()).flatMap(node => { range.selectNodeContents(node); return [...range.getClientRects()]; });
    const ink = { left: Math.min(...rects.map(box => box.left)), right: Math.max(...rects.map(box => box.right)), top: Math.min(...rects.map(box => box.top)), bottom: Math.max(...rects.map(box => box.bottom)) };
    const button = element.closest('button, a, .customer-status, label, select');
    if (button && !button.contains(document.activeElement?.closest?.('input'))) { const box = button.getBoundingClientRect(); if (ink.left < box.left - 1.5 || ink.right > box.right + 1.5 || ink.top < box.top - 4 || ink.bottom > box.bottom + 4) problems.push('outside its button ' + short(button)); }
    if (/^H[1-6]$/.test(element.tagName)) { const ratio = parseFloat(style.lineHeight) / parseFloat(style.fontSize); if (ratio < 1.195) problems.push('heading line height ' + ratio.toFixed(2) + ' ' + short(element)); }
  }
  const actions = document.querySelector('.fm-header-actions');
  if (actions) { const boxes = [document.querySelector('.customer-header .fm-logo'), ...actions.children].filter(Boolean).map(child => child.getBoundingClientRect()).filter(box => box.width);
    boxes.forEach((box, n) => boxes.slice(n + 1).forEach(other => { if (box.right > other.left + .5 && other.right > box.left + .5 && box.bottom > other.top && other.bottom > box.top) problems.push('header parts overlap'); }));
    if (!document.querySelector('.customer-header .language-switch')) problems.push('no language switch'); }
  for (const row of document.querySelectorAll('.customer-orders-row')) { const box = row.getBoundingClientRect(), link = row.querySelector('a').getBoundingClientRect();
    for (const text of row.querySelectorAll('dd')) { const ink = text.getBoundingClientRect(); if (text.scrollWidth > text.clientWidth + 1 || ink.right > box.right - 8 || (ink.right > link.left && ink.left < link.right && ink.bottom > link.top && ink.top < link.bottom)) problems.push('order status is cut ' + short(text)); } }
  for (const button of document.querySelectorAll('.customer-cart-items-heading button')) if (button.checkVisibility()) { const range = document.createRange(); range.selectNodeContents(button); if (new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size > 1) problems.push('two lines in ' + short(button)); }
  const inbox = document.querySelector('section[role=dialog].fixed');
  if (inbox) { const box = inbox.getBoundingClientRect(); if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight || inbox.scrollWidth > inbox.clientWidth) problems.push('notifications outside the screen'); }
  const head = document.querySelector('.login-modal-header');
  if (head) { const edge = head.getBoundingClientRect(), boxes = [...head.querySelectorAll('.login-modal-brand img, .login-modal-brand strong, .language-switch, .login-modal-close')].map(part => part.getBoundingClientRect()).filter(box => box.width);
    if (boxes.some((box, n) => box.left < edge.left - 1 || box.right > edge.right + 1 || boxes.slice(n + 1).some(other => box.right > other.left + 1 && other.right > box.left + 1))) problems.push('dialog header parts overlap'); }
  for (const button of document.querySelectorAll('.language-switch button')) { const box = button.getBoundingClientRect(); if (button.checkVisibility() && (box.width < 44 || box.height < 44)) problems.push('small language button'); }
  if (document.documentElement.scrollWidth > innerWidth) problems.push('page scrolls sideways ' + document.documentElement.scrollWidth + ' > ' + innerWidth);
  return { texts, problems, font: document.fonts.check('16px "DM Sans"', 'ế') && [...document.fonts].some(face => face.family.includes('DM Sans') && face.status === 'loaded'), lang: document.documentElement.lang, title: document.title };
})()`;
const sizes = [[1280, 680], [1440, 780], [768, 1024], [390, 844], [320, 568]];
// Store data, example addresses and the words in the logo are not interface text.
const clean = value => storeData.reduce((rest, name) => rest.replaceAll(name, ' '), value).replace(/\S+@\S+/g, ' ').replace(/^Retail Intelligence$/, ' ');

/** One page, in both languages at all sizes, without loading it again. `store` data is not interface text. */
async function look(page, name, { full = true } = {}) {
  const before = await page.evaluate('window.__same = window.__same ?? Math.random()');
  const speak = language => page.evaluate(`(() => { localStorage.setItem('paspm.language', '${language}'); dispatchEvent(new StorageEvent('storage', { key: 'paspm.language', newValue: '${language}' })); })()`);
  for (const language of ['en', 'vi']) {
    await speak(language);
    for (const [width, height] of sizes) {
      await page.size(width, height);
      await page.evaluate('Promise.race([document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))), new Promise(done => setTimeout(done, 1500))]).then(() => 1)');
      const seen = await page.evaluate(view);
      fonts[seen.font ? 'real' : 'fallback']++;
      check(seen.lang === language, `${name} ${language}: lang="${seen.lang}"`);
      for (const problem of seen.problems) check(false, `${name} ${language} ${width}: ${problem}`);
      for (const shown of [...seen.texts, seen.title]) {
        const rest = clean(shown);
        if (language === 'vi') { const left = words(rest).filter(word => !allowed.vi.has(word)); check(!left.length, `${name} vi: not translated "${shown.slice(0, 90)}" (${left.slice(0, 4)})`); }
        else check(!VIETNAMESE.test(rest.replace(/Tiếng Việt/g, '').replace('Nguyễn Văn A', '')), `${name} en: Vietnamese "${shown.slice(0, 90)}"`);
      }
      if (pictures) {
        const modal = await page.evaluate('!!document.querySelector("dialog[open]")');
        const { data } = await page.call('Page.captureScreenshot', { format: 'jpeg', quality: 72, captureBeyondViewport: full && !modal });
        mkdirSync(pictures, { recursive: true });
        writeFileSync(join(pictures, `${name}-${width}-${language}.jpg`), Buffer.from(data, 'base64'));
      }
    }
  }
  await speak('en'); await page.size(1280, 680);
  check(before === await page.evaluate('window.__same'), name + ': the page was loaded again');
}

async function signIn(page, path = '/customer-home?store=demo-a') {
  await page.go('/login?returnStore=demo-a&returnHome=1', has('#identifier'));
  role = 'END_CUSTOMER';
  await page.evaluate(fill({ '#identifier': 'fixture@example.invalid', '#passcode': 'Fixture-password-2026!' }));
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
  await page.until(has('.customer-header-account button'), 'signed in');
  if (path) await page.go(path, has('.customer-header-account button'));
}

const productCard = has('#fm-products .fm-product');
async function guestPages(page) {
  await page.size(1280, 680);
  await page.go('/customer-home', has('.customer-header')); await page.until(`document.body.innerText.includes('Sông Hồng')`);
  await look(page, 'stores');
  await page.go('/customer-home?q=c%C3%A0', has('.customer-header')); await look(page, 'stores-search');
  await page.go('/customer-home?store=demo-a', productCard); await page.until(shows('row.forYou')); await sleep(300); await look(page, 'home');
  await page.evaluate(press('filter.title')); await sleep(200); await look(page, 'home-filters', { full: false });
  await page.go('/customer-home?store=demo-a', productCard); await page.evaluate(press('home.categories')); await sleep(100); await look(page, 'home-categories', { full: false });
  for (const [name, query] of [['search-results', 'cà phê'], ['search-nothing', 'zzz']]) {
    await page.go('/customer-home?store=demo-a', productCard); await page.evaluate('document.querySelector(".fm-search input").focus()'); await page.evaluate(fill({ '.fm-search input': query })); await page.until(has('.customer-search-results')); await look(page, name, { full: false });
  }
  await page.evaluate('document.querySelector(".fm-search input").closest("form").requestSubmit()'); await sleep(300); await look(page, 'home-nothing-found');
  await page.go('/customer-home?store=demo-b', productCard); await page.until(shows('row.NEW_ARRIVALS')); await look(page, 'home-highlights');
  await page.go('/customer-home?store=gone', shows('home.notFound')); await look(page, 'home-not-found');
  broken = { '/api/storefront/stores': [503, {}] };
  await page.go('/customer-home', shows('directory.failed')); await look(page, 'stores-error');
  broken = { '/api/storefront/demo-a/home': [503, {}], '/api/storefront/demo-a/products': [503, {}] };
  await page.go('/customer-home?store=demo-a', shows('common.tryAgain')); await look(page, 'home-error');
  broken = {};
  await page.go('/product/11?store=demo-a', shows('common.addToCart')); await sleep(400); await look(page, 'product');
  await page.go('/product/13?store=demo-a', shows('common.outOfStock')); await look(page, 'product-out-of-stock');
  await page.go('/product/99?store=demo-a', shows('product.notFound')); await look(page, 'product-not-found');
  await page.go('/storefront?store=demo-a&bundle=1', shows('combo.contents')); await sleep(200); await look(page, 'combo');
  await page.go('/storefront?store=demo-a&bundle=9', shows('combo.gone')); await look(page, 'combo-gone');
  await page.go('/cart?store=demo-a', shows('cart.signIn')); await look(page, 'cart-guest');
  await page.go('/orders?store=demo-a', has('button')); await sleep(300); await look(page, 'orders-guest');
  await page.go('/login', has('#identifier')); await look(page, 'sign-in');
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
  await sleep(200); await look(page, 'sign-in-required');
  await page.evaluate(fill({ '#identifier': 'fixture@example.invalid', '#passcode': 'Wrong-password-2026!' }));
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
  await page.until(has('[role=alert]'), 'sign-in error'); await look(page, 'sign-in-error');
  for (const [name, path] of [['register', '/register'], ['activate', '/activate'], ['forgot-password', '/forgot-password']]) {
    await page.go(path, has('.auth-flow-card')); await look(page, name);
    if (name === 'activate') continue;
    await page.evaluate(fill({ 'input[type=email]': 'fixture@example.invalid' }));
    await page.evaluate('document.querySelector(".auth-flow-card form").requestSubmit()');
    await sleep(600); await look(page, name + '-code');
  }
}

async function customerPages(page) {
  await page.size(1280, 680);
  await signIn(page); await page.until(shows('row.buyAgain')); await look(page, 'home-signed-in');
  await page.evaluate('document.querySelector(".customer-header-account button").click()'); await sleep(100); await look(page, 'account-menu', { full: false });
  await page.go('/customer-home?store=demo-a', productCard); await page.evaluate(`document.querySelector('.customer-header button[aria-haspopup="dialog"]').click()`);
  await page.until('document.querySelectorAll("section[role=dialog].fixed li").length === 8'); await look(page, 'notifications', { full: false });
  await page.go('/customer-home?store=demo-a', productCard); await page.evaluate('document.querySelector("#fm-products .fm-add-cart").click()');
  await sleep(500); await look(page, 'home-added', { full: false });
  await page.evaluate('document.querySelector(".customer-header-action").click()'); await page.until(has('dialog[open]')); await sleep(300); await look(page, 'quick-cart');
  lines = [line(coffee, 2), line(jam, 1, 'OUT_OF_STOCK'), line(bread, 3, 'AVAILABLE', { addedFromBundle: true }), { ...line(nuts, 1, 'NO_LONGER_AVAILABLE'), name: null, unitPrice: null, lineTotal: null }];
  await page.go('/cart?store=demo-a', shows('cart.summary')); await sleep(400); await look(page, 'cart-problems');
  lines = []; await page.go('/cart?store=demo-a', shows('cart.empty')); await look(page, 'cart-empty');
  lines = [line(coffee, 2), line(bread, 1, 'AVAILABLE', { addedFromBundle: true })];
  broken = { '/api/storefront/demo-a/cart': [503, {}] }; await page.go('/cart?store=demo-a', shows('error.server')); await look(page, 'cart-error'); broken = {};
  await page.go('/cart?store=demo-a', shows('cart.summary')); await page.until(shows('row.likeCart')); await look(page, 'cart');
  await page.evaluate(press('cart.clear')); await page.until(shows('cart.clearQuestion')); await look(page, 'cart-clear');
  await page.go('/storefront?store=demo-a&bundle=1', shows('combo.contents')); await sleep(400);
  await page.evaluate(press('combo.add')); await page.until(shows('combo.addedTitle')); await look(page, 'combo-added', { full: false });
  broken = { '/api/storefront/demo-a/cart/bundles': [409, { code: 'BUNDLE_ADD_REJECTED', components: [] }] };
  await page.go('/storefront?store=demo-a&bundle=1', shows('combo.contents')); await sleep(400); await page.evaluate(press('combo.add')); await sleep(700); await look(page, 'combo-not-added', { full: false }); broken = {};
  await page.go('/cart?store=demo-a', shows('cart.summary')); await page.until('!document.querySelector(".customer-checkout-open").disabled');
  await page.evaluate(press('checkout.open')); await page.until(has('.customer-checkout-dialog[open]')); await look(page, 'checkout');
  await page.evaluate(press('checkout.place', 'document.querySelector("dialog[open]")')); await sleep(150); await look(page, 'checkout-field-errors');
  const contactFields = { '[name=fullName]': contact.fullName, '[name=phone]': contact.phone, '[name=email]': contact.email };
  const confirm = '/api/storefront/demo-a/checkout/orders';
  for (const [name, status, body] of [['quote-changed', 409, { code: 'CHECKOUT_QUOTE_STALE' }], ['transfer-off', 503, { code: 'SEPAY_DISABLED' }], ['unknown', 500, {}]]) {
    broken = { [confirm]: [status, body] };
    await page.evaluate(fill(contactFields)); await page.until('!document.querySelector(".customer-checkout-confirm").disabled');
    await page.evaluate('document.querySelector(".customer-checkout-confirm").click()');
    await page.until('!!document.querySelector("dialog[open] .customer-checkout-summary [role=alert]")'); await look(page, 'checkout-' + name);
  }
  broken = {};
  await page.go('/cart', shows('cart.allTitle')); await sleep(300); await look(page, 'carts');
  await page.go('/orders', shows('order.whereShop')); await page.until(shows('order.viewOrders')); await look(page, 'orders-choose-store');
  await page.go('/orders?store=demo-b', has('.customer-header')); await sleep(400); await look(page, 'orders-empty');
  await page.go('/orders?store=demo-a', has('.customer-orders-row')); await look(page, 'orders');
  for (const [n, row] of orders.entries()) { await page.go('/orders?store=demo-a&order=' + row.orderId, has('.order-progress, .customer-orders-details')); await sleep(300);
    await look(page, `order-${n + 1}-${row.fulfillmentStatus.toLowerCase()}-${row.paymentStatus.toLowerCase()}`); }
  broken = { '/api/storefront/demo-a/checkout/orders/40/payment': [503, { code: 'SEPAY_DISABLED' }] };
  await page.go('/orders?store=demo-a&order=40', shows('pay.disabled')); await look(page, 'order-transfer-off'); broken = {};
  await page.go('/orders?store=demo-a&order=32', shows('order.cancel')); await page.evaluate(press('order.cancel')); await sleep(200); await look(page, 'order-cancel', { full: false });
  await page.go('/orders?store=demo-a&order=77', shows('order.notFound')); await look(page, 'order-not-found');
  await page.go('/profile', shows('account.profile')).catch(() => page.until(has('.profile-security'))); await sleep(300); await look(page, 'profile');
  broken = { '/api/auth/refresh': [503, {}] };
  await page.go('/customer-home', shows('session.offlineTitle')); await look(page, 'session-offline'); broken = {};
}

/** The switch: what must stay, what must not be asked again, and where it has no effect. */
async function theSwitch(page) {
  const saved = language => page.evaluate('localStorage.getItem("paspm.language")').then(value => check(value === language, `saved language ${value}, not ${language}`));
  await page.size(1280, 680);
  await page.call('Emulation.setLocaleOverride', { locale: 'vi-VN' });
  await page.go('/customer-home?store=demo-a', productCard); await page.until(shows('row.forYou'));
  check(await page.evaluate('document.documentElement.lang') === 'en' && await page.evaluate('localStorage.getItem("paspm.language")') === null, 'the first visit is English in a Vietnamese browser');
  const named = await page.evaluate('[...document.querySelectorAll(".customer-header .language-switch button")].filter(b => b.checkVisibility()).map(b => b.ariaLabel + "|" + b.ariaPressed + "|" + b.innerText)');
  check(JSON.stringify(named) === JSON.stringify(['English|true|EN', 'Tiếng Việt|false|VI']), 'the switch: ' + JSON.stringify(named));
  check(await page.evaluate('document.querySelector(".customer-header .language-switch").getBoundingClientRect().right <= document.querySelector(".customer-header-action").getBoundingClientRect().left'), 'the switch is left of the cart');

  // Scroll, a typed search, a filter, and focus stay; the server hears nothing.
  await page.evaluate(`document.querySelector('.fm-search input').focus()`);
  await page.evaluate(fill({ '.fm-search input': 'bánh' }));
  await page.evaluate('scrollTo({ top: 700, behavior: "instant" })'); await sleep(400);
  const state = `JSON.stringify([Math.round(scrollY / 60), document.querySelector('.fm-search input').value, window.__mark, location.href])`;
  await page.evaluate('window.__mark = 1');
  // The first key gives the window its focus, which reads the page again by itself. Let that pass.
  for (const type of ['keyDown', 'keyUp']) await page.call('Input.dispatchKeyEvent', { type, key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
  await sleep(900);
  let before = await page.evaluate(state), calls = page.calls.length;
  await page.evaluate('[...document.querySelectorAll(".customer-header .language-switch button")].find(b => b.lang === "vi").focus({ preventScroll: true })');
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }); await page.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await page.until(shows('row.forYou', 'vi'), 'Vietnamese after Enter'); await sleep(400);
  check(await page.evaluate(state) === before, `kept after the switch: ${before} then ${await page.evaluate(state)}`);
  check(await page.evaluate('document.activeElement.lang') === 'vi', 'focus stays on the switch');
  check(page.calls.length === calls, 'new requests: ' + page.calls.slice(calls));
  await saved('vi');

  // No flash: the first text that is ever drawn is Vietnamese.
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.__seen = []; new MutationObserver(() => { const shown = document.body?.innerText.trim(); if (shown) window.__seen.push(document.documentElement.lang + '|' + shown.slice(0, 2000)); }).observe(document, { childList: true, subtree: true, characterData: true });` });
  wait = { '/api/auth/refresh': 300 };
  await page.go('/customer-home?store=demo-a', productCard); wait = {};
  const first = await page.evaluate('window.__seen');
  check(first.length && first.every(entry => entry.startsWith('vi|') && !/\b(Sign in|Loading|Checking|Search|Store home)\b/.test(entry)), 'English before Vietnamese: ' + first.filter(entry => !entry.startsWith('vi|') || /\b(Sign in|Loading|Checking|Search)\b/.test(entry)).slice(0, 2).join(' / ').slice(0, 300));

  // A slow answer that fails after the switch speaks the new language.
  wait = { '/api/storefront/demo-a/home': 900, '/api/storefront/demo-a/products': 900 }; broken = { '/api/storefront/demo-a/home': [503, {}], '/api/storefront/demo-a/products': [503, {}] };
  await page.call('Page.navigate', { url: origin + '/customer-home?store=demo-a' }); await page.until(has('.customer-header .language-switch'));
  await page.evaluate(choose('en')); await page.until(shows('common.tryAgain'), 'the slow error in English');
  await page.evaluate(choose('vi')); await page.until(`${shows('common.tryAgain', 'vi')} && !${shows('common.tryAgain')}`, 'the error follows the switch');
  wait = {}; broken = {};

  // The sign-in dialog: typed text and its error stay, the error changes language.
  await page.go('/login?returnStore=demo-a&returnHome=1', has('#identifier'));
  await page.evaluate(fill({ '#identifier': 'fixture@example.invalid', '#passcode': 'Wrong-password-2026!' }));
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()'); await page.until(shows('login.invalid', 'vi'), 'sign-in error');
  calls = page.calls.length;
  await page.evaluate(choose('en')); await page.until(shows('login.invalid'), 'sign-in error in English');
  check(await page.evaluate('document.querySelector("#identifier").value') === 'fixture@example.invalid' && page.calls.length === calls, 'the sign-in dialog keeps its text');
  check(await page.evaluate('document.querySelector(".login-modal-header .language-switch button").checkVisibility()'), 'the switch in the sign-in dialog');

  // Sign in and out keep the choice.
  await page.evaluate(choose('vi')); await signIn(page, null); await saved('vi'); await page.until('document.documentElement.lang === "vi"');

  // An open checkout: a second tab changes the language, the quote and the typed contact stay.
  await page.go('/cart?store=demo-a', shows('cart.summary', 'vi')); await page.until('!document.querySelector(".customer-checkout-open").disabled');
  await page.evaluate('document.querySelector(".customer-checkout-open").click()'); await page.until(has('.customer-checkout-dialog[open]'));
  await page.evaluate(fill({ '[name=fullName]': 'N', '[name=note]': 'Ghi chú đang gõ dở' })); await page.evaluate('document.querySelector("[name=phone]").focus()');
  await page.evaluate('document.querySelector(".customer-checkout-confirm").click()'); await page.until(shows('contact.nameError', 'vi'), 'field error'); await sleep(200);
  const checkout = `JSON.stringify([document.querySelector('[name=fullName]').value, document.querySelector('[name=note]').value, document.activeElement.name, document.querySelector('.customer-checkout-expiry time').dateTime, !!document.querySelector('.customer-checkout-dialog[open]')])`;
  before = await page.evaluate(checkout);
  const port = new URL(page.ws.url).port;
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const second = await tab(target.webSocketDebuggerUrl);
  await second.size(1280, 680); await second.go('/customer-home?store=demo-a', productCard); await sleep(500);
  calls = page.calls.length;
  await second.evaluate(choose('en'));
  await page.until(shows('contact.nameError'), 'the other tab changed this one');
  check(await page.evaluate(checkout) === before, `the open checkout: ${before} then ${await page.evaluate(checkout)}`);
  check(await page.evaluate(shows('checkout.title')), 'checkout title in English');
  check(page.calls.length === calls, 'the other tab caused requests: ' + page.calls.slice(calls));
  await second.evaluate(choose('vi')); await page.until(shows('checkout.title', 'vi'));
  second.close(); await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);

  // Staff pages are English although Vietnamese is saved, also their shared parts.
  for (const staff of ['STORE_ADMIN', 'MERCHANDISER', 'SYSTEM_ADMIN']) {
    role = staff; const known = unexpected.length;
    await page.go('/profile', has('.profile-security')); await sleep(300);
    const seen = await page.evaluate(view);
    check(seen.lang === 'en' && seen.title === text('title.app'), `${staff}: lang ${seen.lang}, title ${seen.title}`);
    for (const shown of seen.texts) check(!VIETNAMESE.test(clean(shown)), `${staff}: Vietnamese "${shown.slice(0, 80)}"`);
    check(!await page.evaluate(has('.language-switch')), staff + ' has no language switch');
    unexpected.length = known; // Staff data is not part of this fixture.
  }
  await saved('vi');
  // The first thing a returning member of staff sees is English too.
  const back = await page.evaluate('window.__seen'); check(back.every(entry => entry.startsWith('en|')), 'a staff page began in Vietnamese');

  // Storage refuses our keys: the page works, in English, and the switch works for this tab. (A session needs storage by itself.)
  role = null;
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.hash === '#blocked') for (const name of ['getItem', 'setItem']) { const real = Storage.prototype[name];
    Storage.prototype[name] = function (key, ...rest) { if (key.startsWith('paspm.')) throw new DOMException('blocked', 'SecurityError'); return real.call(this, key, ...rest); }; }` });
  await page.go('/customer-home#blocked', has('.customer-header')); await page.until(shows('directory.title'), 'English without storage');
  await page.evaluate(choose('vi')); await page.until(shows('directory.title', 'vi'), 'switch without storage');
}

/** Before anything is drawn, the document already has the saved language. And coming back to the tab reads the page again. */
async function startAndReturn(page) {
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `{ const real = Element.prototype.appendChild;
    Element.prototype.appendChild = function (child) { if (this.id === 'root' && !window.__first) window.__first = document.documentElement.lang + '|' + document.title; return real.call(this, child); }; }` });
  await page.evaluate('localStorage.setItem("paspm.language", "vi")');
  for (const path of ['/customer-home', '/login']) {
    await page.go(path, '!!window.__first');
    check(await page.evaluate('window.__first') === 'vi|' + text('title.app', 'vi'), `${path}: first drawn as ${await page.evaluate('window.__first')}`);
  }
  await page.evaluate('localStorage.setItem("paspm.language", "en")');
  await page.size(1280, 680); await signIn(page);
  for (const [path, ready, reads] of [['/cart?store=demo-a', shows('cart.summary'), ['home', 'checkout/payment-methods']], ['/orders?store=demo-a', has('.customer-orders-row'), ['checkout/orders', 'checkout/orders/40']], ['/product/12?store=demo-a', has('.customer-header'), ['products/12']]]) {
    await page.go(path, ready); await sleep(1300);
    const from = page.calls.length;
    await page.evaluate('window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange"))'); await sleep(400);
    const again = page.calls.slice(from);
    for (const one of reads) check(again.filter(call => call === 'GET /api/storefront/demo-a/' + one).length === 1, `${path}: coming back did not read ${one} once: ${again}`);
  }
}

let page;
try {
  page = await tab(await waitForDevToolsPage(profile));
  if (part('guest')) await guestPages(page);
  if (part('customer')) await customerPages(page);
  // An earlier part breaks the session on purpose, and the app keeps its retry time in storage.
  if (part('switch')) { await page.evaluate('localStorage.clear()'); await page.go('/customer-home', has('.customer-header')); await page.evaluate('localStorage.clear()'); role = null; await page.call('Network.clearBrowserCookies'); await theSwitch(page); }
  if (part('return')) { await page.evaluate('localStorage.clear()'); await page.go('/customer-home', has('.customer-header')); await page.evaluate('localStorage.clear()'); role = null; await page.call('Network.clearBrowserCookies'); await startAndReturn(page); }
  assert.deepEqual([...failures], []);
  assert.deepEqual([...new Set(unexpected)], []);
  assert.deepEqual(errors, []);
  process.stdout.write(`PASS: both languages on every customer page${only.length ? ' (' + only.join(' ') + ')' : ''}. Views in DM Sans: ${fonts.real}, in the fallback font: ${fonts.fallback}.\n`);
} finally {
  // Chrome closes itself first, so that nothing is still written to its profile.
  if (page?.ws.readyState === 1) page.ws.send(JSON.stringify({ id: 1e6, method: 'Browser.close' }));
  await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(3000)]);
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
