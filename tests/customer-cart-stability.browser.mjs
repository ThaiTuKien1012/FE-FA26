// Run with Vite on port 3000 (or set PASPM_TEST_ORIGIN) and CUSTOMER_TEST_CHROME set to Chrome's executable.
// Browser fixture: every cart answer is delayed. While an existing cart is being updated, nothing on the
// cart page or in the quick cart may move, appear, disappear or flash.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-cart-stability-'));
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

const store = { storeSlug: 'demo-a', name: 'Demo Store A', iconUrl: null, bannerUrl: null };
const product = (productId, name, sellingPrice) => ({ productId, name, description: null, imageUrl: null, unit: 'item',
  sellingPrice, category: { categoryId: 1, name: 'Food' }, availability: 'AVAILABLE' });
const honey = product(44, 'Honey', 55000);
const jam = product(55, 'Jam', 35000);
const home = { store, campaignName: 'Fixture', fallbackType: 'NONE', catalog: [{ categoryId: 1, name: 'Food', products: [product(11, 'Bread', 42000)] }], highlights: [],
  zones: [{ name: 'Main', placements: [
    { type: 'CROSS_SELL', blockNo: 1, anchorProductId: 11, products: [honey], interactionToken: 'signed-CROSS_SELL-1' },
    { type: 'FBT', blockNo: 2, anchorProductId: 11, products: [product(11, 'Bread', 42000), jam], interactionToken: 'signed-FBT-2' },
  ] }] };

// Server state.
let lines, version, unavailable, getDelay = 0, writeDelay = 0, rejectWrite = null, failGets = 0;
const writes = [], unexpected = [], interactions = [];
function resetCart({ only } = {}) {
  lines = [[1, 11, 'Bread', 2, 42000], [2, 22, 'Milk', 1, 21000], [3, 33, 'Rice', 1, 90000]]
    .map(([itemId, productId, name, quantity, unitPrice]) => ({ itemId, productId, name, quantity, unitPrice }))
    .slice(0, only ?? 3);
  version = 1; unavailable = false; rejectWrite = null; failGets = 0; getDelay = 0; writeDelay = 0; writes.length = 0;
}
const cartView = () => ({ cartId: 1, store, version, currency: 'VND', updatedAt: null,
  items: lines.map(line => ({ ...line, imageUrl: null, unit: 'item', lineTotal: line.quantity * line.unitPrice,
    state: unavailable && line.itemId === 3 ? 'OUT_OF_STOCK' : 'AVAILABLE' })),
  subtotal: lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) });

async function respond({ requestId, request }) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }),
  });
  let body, status = 200;
  const cartMatch = /^\/api\/storefront\/demo-a\/cart(?:\/items(?:\/(\d))?)?$/.exec(url.pathname);
  if (url.pathname === '/api/auth/login' || url.pathname === '/api/auth/refresh') {
    body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  } else if (url.pathname === '/api/auth/me') {
    body = { userId: 12, name: 'Customer Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  } else if (url.pathname === '/api/storefront/stores') body = [store];
  else if (request.method === 'GET' && /^\/api\/storefront\/demo-[ab]\/(category-shelves|(cart|products\/\d+)\/(category-shelf|related-products))$/.test(url.pathname)) body = [];
  else if (url.pathname === '/api/storefront/demo-a/home') body = home;
  else if (url.pathname === '/api/storefront/demo-a/products') body = { items: [product(11, 'Bread', 42000)], page: 0, pageSize: 20, totalElements: 1 };
  else if (url.pathname === '/api/storefront/demo-a/checkout/payment-methods') body = ['PAY_AT_PICKUP'];
  else if (/interaction/.test(url.pathname)) { interactions.push(request.postData); body = {}; }
  else if (cartMatch && request.method === 'GET') {
    await sleep(getDelay);
    if (failGets > 0) { failGets--; status = 500; body = { error: 'Fixture outage' }; } else body = cartView();
  } else if (cartMatch) {
    writes.push(`${request.method} ${url.pathname}`);
    const rejected = rejectWrite; rejectWrite = null;
    await sleep(writeDelay);
    if (rejected) { status = rejected.status; body = { code: rejected.code, error: 'Fixture rejection' }; }
    else {
      const itemId = cartMatch[1] && Number(cartMatch[1]);
      if (request.method === 'PATCH') lines.find(line => line.itemId === itemId).quantity = JSON.parse(request.postData).quantity;
      else if (request.method === 'DELETE') lines = itemId ? lines.filter(line => line.itemId !== itemId) : [];
      version++;
      body = cartView();
    }
  }
  if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 }; // the bell
  if (body === undefined) { unexpected.push(`${request.method} ${url.pathname}`); status = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [
    { name: 'Content-Type', value: 'application/json' },
    ...(['/api/auth/login', '/api/auth/refresh'].includes(url.pathname) ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : []),
  ], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

let page;
const failures = [];
const rows = [];
let context = '';
const check = (ok, label) => { if (!ok) failures.push(`${context}: ${label}`); };
const same = (actual, expected, label) => {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a === b) return;
  let at = 0; while (a[at] === b[at]) at++;
  failures.push(`${context}: ${label} | was …${b.slice(Math.max(0, at - 70), at + 70)}… | now …${a.slice(Math.max(0, at - 70), at + 70)}…`);
};
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error(`UI timeout: ${context}: ${label} ${JSON.stringify({ failures, unexpected,
    text: await page.evaluate('document.body.innerText.slice(0, 900)') })}`);
}

const surfaces = {
  'cart page': { root: '#cart-main', total: '.customer-cart-subtotal' },
  'quick cart': { root: 'dialog[open]', total: '.fm-cart-dialog-subtotal strong' },
};
let surface = surfaces['cart page'];
const q = value => JSON.stringify(value);
const inRoot = selector => `document.querySelector(${q(surface.root)})?.querySelector(${q(selector)})`;
const button = label => inRoot(`button[aria-label="${label}"]`);
const textButton = text => `[...document.querySelector(${q(surface.root)}).querySelectorAll('button')].find(b => b.innerText.trim() === ${q(text)})`;
const content = () => inRoot('.fm-cart-content');
const idle = () => until(`${content()}?.getAttribute('aria-busy') === 'false'`, 'cart idle');

/** Positions of everything in the cart, how every button looks, and the figures on screen. */
const snapshot = () => page.evaluate(`(() => {
  const root = document.querySelector(${q(surface.root)});
  const round = value => Math.round(value * 2) / 2;
  const box = el => { const r = el.getBoundingClientRect(); return [round(r.top), round(r.left), round(r.width), round(r.height)]; };
  const shown = el => el.getClientRects().length && !el.closest('.sr-only');
  const name = el => el.getAttribute('aria-label') || String(el.className).slice(0, 40) || el.tagName;
  return {
    scroll: [Math.round(scrollY), Math.round(root.querySelector('.fm-cart-dialog-body')?.scrollTop ?? 0)],
    boxes: [...root.querySelectorAll('li.customer-cart-line, button, strong, .customer-cart-message, .customer-cart-checkout-blocker, .customer-cart-summary, .customer-cart-items, .fm-cart-dialog-footer, .customer-suggestion')]
      .filter(shown).map(el => [name(el), ...box(el)]),
    looks: [...root.querySelectorAll('button')].filter(shown).map(el => { const s = getComputedStyle(el);
      return [el.getAttribute('aria-label') || el.innerText.trim(), s.opacity, s.color, s.backgroundColor, s.borderTopColor]; }),
    figures: [...root.querySelectorAll('li.customer-cart-line, ${'.customer-cart-subtotal'}, .fm-cart-dialog-subtotal')].filter(shown).map(el => el.innerText),
    line: root.querySelector('li.customer-cart-line') && round(root.querySelector('li.customer-cart-line').getBoundingClientRect().top),
    total: root.querySelector(${q(surface.total)}) && round(root.querySelector(${q(surface.total)}).getBoundingClientRect().top),
  };
})()`);
const topOf = expression => page.evaluate(`Math.round((${expression}).getBoundingClientRect().top * 2) / 2`);

async function pointerAt(expression) {
  await page.evaluate(`(${expression}).scrollIntoView({ block: 'center' })`);
  const [x, y] = await page.evaluate(`(() => { const r = (${expression}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await page.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  // The focus style of another control (the dialog opens on its close button) is not what is measured.
  await page.evaluate('document.activeElement?.blur?.()');
  await sleep(300);
  return async () => { for (const type of ['mousePressed', 'mouseReleased']) await page.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
}
async function key(name) {
  const [code, text] = name === 'Enter' ? [13, '\r'] : [9, ''];
  await page.call('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
  await page.call('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: code });
}
const pressWithKeyboard = async expression => { await page.evaluate(`(${expression}).focus()`); await key('Enter'); };
const focused = () => page.evaluate(`document.activeElement === document.body ? 'BODY' : document.activeElement.getAttribute('aria-label') || document.activeElement.innerText.trim()`);

async function open(name, options) {
  resetCart(options);
  surface = surfaces[name];
  await page.call('Page.navigate', { url: origin + (name === 'cart page' ? '/cart?store=demo-a' : '/customer-home?store=demo-a') });
  if (name === 'quick cart') {
    await until('!!document.querySelector(".fm-cart-trigger") && !!document.querySelector(".customer-header-account button:not(.customer-sign-in)")', 'signed-in home');
    await sleep(300);
    await page.evaluate('document.querySelector(".fm-cart-trigger").click()');
  }
  await until(`!!${button('Increase quantity of Bread')}`, 'cart lines');
  await sleep(300);
  await idle();
}

/** One + press with a delayed answer: compare the screen before, during and after. */
async function pressPlus(label, expected) {
  writeDelay = 1000;
  const plus = button('Increase quantity of Bread');
  const press = await pointerAt(plus);
  const before = await snapshot(), buttonBefore = await topOf(plus), sent = writes.length, tracked = interactions.length;
  await press();
  await sleep(350);
  const during = await snapshot(), buttonDuring = await topOf(plus);
  same(during.scroll, before.scroll, `${label}: scroll position while updating`);
  same(during.boxes, before.boxes, `${label}: positions while updating`);
  same(during.looks, before.looks, `${label}: button appearance while updating`);
  same(during.figures, before.figures, `${label}: quantity and totals while updating`);
  check(await page.evaluate(`${content()}.getAttribute('aria-busy') === 'true'`), `${label}: aria-busy is kept`);
  check(await page.evaluate(`[...${content()}.querySelectorAll('[role=status]')].some(el => /Updating your cart/.test(el.textContent)
    && el.getBoundingClientRect().width <= 1 && el.getBoundingClientRect().height <= 1)`), `${label}: screen-reader status without space`);
  check(await page.evaluate(`!/Loading your cart/.test(${content()}.innerText)`), `${label}: no visible loading text`);
  check(await page.evaluate(`document.activeElement === ${plus}`), `${label}: focus stays on the pressed button`);
  // A second press, and every other control, is ignored while the request is pending.
  for (const other of [plus, button('Remove Milk'), button('Increase quantity of Milk'), textButton('Clear cart'), textButton('Refresh'), textButton('Checkout'), textButton('Add'),
    `document.querySelector(${q(surface.root)}).querySelector('button[aria-label="Add Honey to cart"]')`]) {
    await page.evaluate(`(${other})?.click()`);
  }
  await sleep(100);
  same((await snapshot()).boxes, before.boxes, `${label}: positions after extra presses`);
  check(writes.length === sent + 1, `${label}: only one request while pending, got ${writes.slice(sent).join(', ')}`);
  check(interactions.length === tracked, `${label}: an ignored press is not counted as a click`);
  await until(`${plus}.previousElementSibling.textContent === ${q(String(expected))}`, `${label}: server quantity`);
  await idle();
  await sleep(200);
  const after = await snapshot(), buttonAfter = await topOf(plus);
  // A longer figure may change a width in the answer; tops and heights must not change.
  const tops = boxes => boxes.map(([name, top, , , height]) => [name, top, height]);
  same(tops(after.boxes), tops(before.boxes), `${label}: tops and heights after the answer`);
  rows.push(`${context} ${label}: line ${before.line}/${during.line}/${after.line}, button ${buttonBefore}/${buttonDuring}/${buttonAfter}, total ${before.total}/${during.total}/${after.total}`);
}

async function scenarios(name) {
  await open(name);
  await pressPlus('clean cart', 3);

  if (name === 'cart page') {
    // Checkout must stay usable-looking and the blocker message must not come and go.
    await open(name);
    unavailable = true;
    await page.evaluate(`${textButton('Refresh')}.click()`);
    await until(`!!${inRoot('.customer-cart-checkout-blocker')}`, 'checkout blocker');
    await idle();
    await pressPlus('blocked checkout', 3);
  }

  // An error that is on screen stays until the server answers the next request.
  await open(name);
  rejectWrite = { status: 409, code: 'INSUFFICIENT_SELLABLE_STOCK' };
  await page.evaluate(`${button('Increase quantity of Bread')}.click()`);
  await until(`!!${inRoot('.customer-cart-message')}`, 'error message');
  await idle();
  writeDelay = 1000;
  const press = await pointerAt(button('Increase quantity of Bread'));
  const withError = await snapshot();
  await press();
  await sleep(350);
  same((await snapshot()).boxes, withError.boxes, 'error shown: positions while updating');
  await until(`!${inRoot('.customer-cart-message')}`, 'error cleared by the server answer');

  // A failed update asks for a reload; the reload button stays while the cart is being read again.
  await open(name);
  rejectWrite = { status: 500 }; failGets = 1;
  await page.evaluate(`${button('Increase quantity of Bread')}.click()`);
  await until(`!!(${textButton('Reload cart')})`, 'reload offered');
  await idle();
  getDelay = 1000;
  const reload = await pointerAt(textButton('Reload cart'));
  const beforeReload = await snapshot();
  await reload();
  await sleep(350);
  const duringReload = await snapshot();
  same(duringReload.boxes, beforeReload.boxes, 'reload: positions while reading');
  same(duringReload.looks, beforeReload.looks, 'reload: button appearance while reading');
  await until(`!(${textButton('Reload cart')}) && !${inRoot('.customer-cart-message')}`, 'reload finished');

  // Keyboard: reaching the lower limit keeps focus on the pressed button.
  await open(name);
  writeDelay = 600;
  const minus = button('Decrease quantity of Bread');
  await pressWithKeyboard(minus);
  await until(`${minus}.nextElementSibling.textContent === '1'`, 'quantity one');
  await idle();
  await sleep(200);
  check(await focused() === 'Decrease quantity of Bread', `limit: focus stays on the pressed button, got ${await focused()}`);
  check(await page.evaluate(`${minus}.disabled || ${minus}.getAttribute('aria-disabled') === 'true'`), 'limit: the minus button is unavailable');
  await key('Enter');
  await sleep(200);
  check(writes.length === 1, `limit: no request below one, got ${writes.length}`);
  await key('Tab');
  await sleep(100);
  check(await page.evaluate(`${minus}.disabled`), 'limit: natively disabled once focus has left');

  // Keyboard: after removing a line, focus moves to the neighbouring line, never to the page body.
  for (const [removed, next] of [['Bread', 'Increase quantity of Milk'], ['Rice', 'Increase quantity of Milk']]) {
    await open(name);
    writeDelay = 600;
    await pressWithKeyboard(button(`Remove ${removed}`));
    await until(`!${button(`Remove ${removed}`)}`, `${removed} removed`);
    await idle();
    await sleep(200);
    check(await focused() === next, `remove ${removed}: focus on ${next}, got ${await focused()}`);
  }

  // Keyboard: removing the last line, or all lines, leaves focus on a control of the cart.
  const emptied = name === 'cart page' ? 'Explore products' : 'Close cart';
  await open(name, { only: 1 });
  await pressWithKeyboard(button('Remove Bread'));
  await until(`!${button('Remove Bread')}`, 'only line removed');
  await idle();
  await sleep(200);
  check(await focused() === emptied, `remove only line: focus on ${emptied}, got ${await focused()}`);

  await open(name);
  writeDelay = 600;
  await pressWithKeyboard(textButton('Clear cart'));
  await until(`!!(${textButton('Remove all')})`, 'confirm clearing');
  await pressWithKeyboard(textButton('Remove all'));
  await until(`!${button('Remove Bread')}`, 'cart cleared');
  await idle();
  await sleep(200);
  check(await focused() === emptied, `clear: focus on ${emptied}, got ${await focused()}`);
}

try {
  const pageUrl = await waitForDevToolsPage(profile);
  assert.ok(pageUrl, 'Chrome DevTools started');
  const ws = new WebSocket(pageUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  const errors = [];
  // A navigation drops the delayed requests of the page it leaves; answering those fails and does not matter.
  page.on('Fetch.requestPaused', data => respond(data).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Network.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setFocusEmulationEnabled', { enabled: true });
  resetCart();
  await page.call('Page.navigate', { url: origin + '/login' });
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await page.evaluate(`(()=>{for(const [id,value] of [['identifier','fixture@example.invalid'],['passcode','Fixture-password-2026!']]){
    const input=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));}document.querySelector('#identifier').closest('form').requestSubmit();})()`);
  await until('location.pathname === "/customer-home"', 'customer home after sign-in');

  for (const [width, height, mobile] of [[1280, 800, false], [390, 844, true]]) {
    await page.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    // The first load of a cart still says so.
    context = `${width}px cart page`;
    resetCart();
    getDelay = 1500;
    surface = surfaces['cart page'];
    await page.call('Page.navigate', { url: origin + '/cart?store=demo-a' });
    await until(`[...(${content()}?.querySelectorAll('[role=status]') ?? [])].some(el => /Loading your cart/.test(el.textContent) && el.getBoundingClientRect().width > 1)`, 'first load text');
    for (const name of Object.keys(surfaces)) {
      context = `${width}px ${name}`;
      await scenarios(name);
      if (process.env.PASPM_CART_EVIDENCE) {
        const shot = await page.call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(process.env.PASPM_CART_EVIDENCE, `${width}-${name.replace(' ', '-')}.png`), Buffer.from(shot.data, 'base64'));
      }
    }
  }
  process.stdout.write('Tops before/during/after the + press, in px:\n' + rows.join('\n') + '\n');
  assert.deepEqual(failures, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  process.stdout.write('PASS: the cart page and the quick cart stay still while the cart is updated.\n');
  ws.close();
} finally {
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
