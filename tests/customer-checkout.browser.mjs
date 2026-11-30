// Run with Vite serving locally: node --import tsx tests/customer-checkout.browser.mjs
// Cart -> checkout -> result on MOCK checkout data (CHECKOUT_DATA_SOURCE = 'mock'), at 390 px and 1440 px:
// "Thanh toán" enabled/disabled with its reason, quote lines and totals, pickup and bank-transfer method, the "Dữ liệu mẫu"
// badge, place order, pending transfer instructions with a placeholder account and QR, simulated paid / review / expired,
// cancel, and every error scenario (quote stale -> new quote, out of stock, payment unavailable) plus a discount fixture.
// The F10 cart is answered by fixtures; no checkout or payment endpoint may be called in mock mode.
// Optional PASPM_CHECKOUT_EVIDENCE=<dir> saves screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { RECO_PRODUCTS as P, recoProducts, recoStorefrontFixture, STOREFRONT_SLUG, STOREFRONT_STORE } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const evidence = process.env.PASPM_CHECKOUT_EVIDENCE || null;
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-customer-checkout-'));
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
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)})`, text);
const text = () => evaluate('document.querySelector("main").innerText');
async function click(label) {
  const find = `[...document.querySelectorAll("button")].find(b=>(b.innerText.trim()===${JSON.stringify(label)}||b.innerText.trim().startsWith(${JSON.stringify(label + ' ·')}))&&!b.disabled)`;
  await until(`!!(${find})`, 'button ' + label);
  await evaluate(`(${find}).click()`);
}

const products = recoProducts(origin);
const line = (id, quantity, state = 'AVAILABLE') => { const item = products.find(product => product.productId === id);
  return { itemId: 900 + id, productId: id, name: item.name, imageUrl: item.imageUrl, unit: item.unit, quantity,
    unitPrice: state === 'NO_LONGER_AVAILABLE' ? null : item.sellingPrice, lineTotal: state === 'NO_LONGER_AVAILABLE' ? null : item.sellingPrice * quantity, state, addedFromBundle: false }; };
let cartItems = [line(P.milk, 2), line(P.honey, 1)];
const cartBody = () => ({ cartId: 41, store: STOREFRONT_STORE, version: 5, currency: 'VND', updatedAt: null, items: cartItems,
  subtotal: cartItems.some(item => item.lineTotal === null) ? null : cartItems.reduce((sum, item) => sum + item.lineTotal, 0) });

async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/videos/')) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  calls.push({ path: url.pathname, method: request.method });
  let responseCode = 200, body, front;
  if (['/api/auth/login', '/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'Khách Fixture', email: 'fixture@example.invalid', roleCode: 'END_CUSTOMER', storeId: null, status: 'ACTIVE', emailVerified: true };
  else if (url.pathname === `/api/storefront/${STOREFRONT_SLUG}/cart` && request.method === 'GET') body = cartBody();
  else if (front = recoStorefrontFixture(url.pathname, request.method, origin, true)) { responseCode = front.status; body = front.body; }
  else { unexpected.push(request.method + ' ' + url.pathname); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

async function viewport(width) { await call('Emulation.setDeviceMetricsOverride', { width, height: width < 768 ? 844 : 1000, deviceScaleFactor: 1, mobile: width < 768 }); await sleep(200); }
async function signInToCart() {
  await evaluate('try{localStorage.clear();sessionStorage.clear()}catch{}'); await call('Network.clearBrowserCookies');
  await call('Page.navigate', { url: `${origin}/login?returnStore=${STOREFRONT_SLUG}&returnCart=1` });
  await until('!!document.querySelector("#identifier")', 'sign-in form');
  await evaluate(`(()=>{const set=(id,v)=>{const e=document.getElementById(id);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}));};set('identifier','fixture@example.invalid');set('passcode','Fixture-password-2026!');document.querySelector('#identifier').closest('form').requestSubmit();})()`);
  await until(`location.pathname === '/cart' && !!document.querySelector('.customer-cart-checkout')`, 'cart after sign-in');
}
/** In-app navigation (keeps the fixture session) to the checkout with a mock scenario. */
async function openCheckout(scenario) {
  await evaluate(`history.pushState({screen:'customer-checkout'},'','/checkout?store=${STOREFRONT_SLUG}${scenario ? '&mockCheckout=' + scenario : ''}');dispatchEvent(new PopStateEvent('popstate'))`);
  await until('!!document.querySelector("[data-step=checkout] .customer-checkout-summary")', 'checkout quote ' + (scenario ?? 'default'));
}
async function layoutChecks(label) {
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, label + ': no horizontal overflow');
  const small = await evaluate(`[...document.querySelectorAll('main button, main input, .customer-cart-checkout')].filter(e=>e.getClientRects().length).map(e=>e.tagName==='INPUT'?(e.closest('label')||e):e).map(e=>{const r=e.getBoundingClientRect();return [e.innerText.trim(),Math.round(r.width),Math.round(r.height)]}).filter(([,w,h])=>w<44||h<44)`);
  // The shared header is not part of this change; every control in the page content is checked (a radio by its label row).
  assert.deepEqual(small, [], label + ': actions are at least 44 x 44 px');
}
async function shot(name) {
  if (!evidence) return;
  const metrics = await call('Page.getLayoutMetrics');
  const image = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(metrics.cssLayoutViewport.clientWidth), height: Math.min(Math.ceil(metrics.cssContentSize.height), 6000), scale: 1 } });
  writeFileSync(join(evidence, name + '.png'), Buffer.from(image.data, 'base64'));
}
const checkoutCalls = () => calls.filter(item => item.path.includes('/checkout') || item.path.includes('/payment'));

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
    // 1. Happy path: cart -> Thanh toán -> quote -> Đặt hàng -> pending transfer -> simulated paid.
    cartItems = [line(P.milk, 2), line(P.honey, 1)];
    await signInToCart();
    assert.equal(await evaluate('document.querySelector(".customer-cart-checkout").disabled'), false);
    const order = await evaluate('(()=>{const s=document.querySelector(".customer-cart-summary"),b=document.querySelector(".customer-cart-checkout"),r=document.querySelector("[data-module=CART_SUGGESTIONS]");return {inSummary:s.contains(b),railAfter:!r||r.getBoundingClientRect().top>=s.getBoundingClientRect().bottom-1||r.getBoundingClientRect().right<=s.getBoundingClientRect().left+1}})()');
    assert.deepEqual(order, { inSummary: true, railAfter: true }, 'checkout button in the summary; the #33 rail never sits between the lines and the total');
    await shot(`cart-${width}`);
    await click('Thanh toán');
    await until('location.pathname === "/checkout" && !!document.querySelector("[data-step=checkout] .customer-checkout-summary")', 'checkout page');
    const page = await text();
    for (const expected of ['Dữ liệu mẫu', 'Sữa tươi', '2 × 21.001 ₫', 'Mật ong nguyên chất', 'Tạm tính', '81.001 ₫', 'Tổng thanh toán', 'Nhận tại cửa hàng', 'Chuyển khoản ngân hàng', 'Báo giá có hiệu lực đến'])
      assert.ok(page.includes(expected), `checkout shows ${expected}`);
    assert.ok(!page.includes('Giảm giá'), 'no discount row when the quote has none');
    await layoutChecks(`checkout ${width}`); await shot(`checkout-${width}`);
    await click('Đặt hàng');
    await until('location.search.includes("order=") && document.querySelector("[data-step=result]")?.dataset.outcome === "pending"', 'pending result');
    const result = await text();
    for (const expected of ['Chờ thanh toán', 'Thông tin chuyển khoản', 'NGAN-HANG-MAU', '0000000000', 'TAI KHOAN MAU - KHONG CHUYEN TIEN', '81.001 ₫', 'Mã QR minh hoạ', 'Dữ liệu mẫu', 'PASPM'])
      assert.ok(result.includes(expected), `pending result shows ${expected}`);
    await layoutChecks(`pending ${width}`); await shot(`result-pending-${width}`);
    await click('Thanh toán thành công');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "paid"', 'paid result');
    await has('Đã thanh toán'); await has('Đã xác nhận');
    await shot(`result-paid-${width}`);
    checks.push(`${width}: cart -> checkout -> order -> pending transfer -> simulated paid, mock badge, placeholder account, no discount row`);

    // 2. Simulated review and expiry, and cancel.
    await openCheckout(); await click('Đặt hàng');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "pending"', 'pending again');
    await click('Chuyển khoản sai');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "review"', 'review');
    await has('Đang chờ cửa hàng kiểm tra'); await has('vui lòng không chuyển khoản lại');
    assert.equal(await evaluate('![...document.querySelectorAll("button")].some(b=>b.innerText.trim()==="Huỷ đơn hàng")'), true, 'no cancel while under review');
    await shot(`result-review-${width}`);
    await openCheckout(); await click('Đặt hàng');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "pending"', 'pending for expiry');
    await click('Hết hạn thanh toán');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "failed"', 'expired');
    await has('Thanh toán không thành công');
    await shot(`result-failed-${width}`);
    await openCheckout(); await click('Đặt hàng');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "pending"', 'pending for cancel');
    await click('Huỷ đơn hàng');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "failed"', 'cancelled');
    await has('Đơn hàng đã huỷ');
    checks.push(`${width}: simulated review (no cancel, no repay), expired and customer cancel`);

    // 3. Error scenarios from the contract.
    await openCheckout('quote-stale'); await click('Đặt hàng');
    await until('!!document.querySelector("[data-error=CHECKOUT_QUOTE_STALE]")', 'stale quote');
    await has('Giỏ hàng hoặc giá đã thay đổi. Hãy xem báo giá mới rồi xác nhận lại.');
    assert.equal(await evaluate('[...document.querySelectorAll("button")].find(b=>b.innerText.startsWith("Đặt hàng")).disabled'), true, 'no silent order at a new price');
    await shot(`error-stale-${width}`);
    await click('Xem báo giá mới');
    await until('!document.querySelector("[data-error]") && [...document.querySelectorAll("button")].some(b=>b.innerText.startsWith("Đặt hàng")&&!b.disabled)', 'new quote');
    await click('Đặt hàng');
    await until('document.querySelector("[data-step=result]")?.dataset.outcome === "pending"', 'order after the new quote');
    await openCheckout('out-of-stock'); await click('Đặt hàng');
    await until('!!document.querySelector("[data-error=INSUFFICIENT_SELLABLE_STOCK]")', 'out of stock');
    await has('Một số sản phẩm không còn đủ hàng. Hãy quay lại giỏ hàng để điều chỉnh.');
    await shot(`error-stock-${width}`);
    await click('Quay lại giỏ hàng');
    await until('location.pathname === "/cart"', 'back to the cart');
    await openCheckout('payment-unavailable'); await click('Đặt hàng');
    await until('document.querySelector("[data-step=result]") && document.body.innerText.includes("Cửa hàng chưa sẵn sàng nhận thanh toán chuyển khoản")', 'payment unavailable');
    assert.equal(await evaluate('!document.querySelector(".customer-checkout-transfer")'), true, 'no transfer details without an attempt');
    await openCheckout('discount');
    await has('Giảm giá');
    assert.ok((await text()).includes('−2.100 ₫'), 'discount comes from the quote');
    await shot(`checkout-discount-${width}`);
    checks.push(`${width}: quote stale -> new quote -> order, out of stock -> cart, payment unavailable (503), discount only when the quote has one`);

    // 4. Disabled checkout with its reason.
    cartItems = [];
    await signInToCart();
    assert.equal(await evaluate('document.querySelector(".customer-cart-checkout").disabled'), true);
    await has('Giỏ hàng đang trống.');
    cartItems = [line(P.milk, 1), line(P.juice, 1, 'OUT_OF_STOCK')];
    await signInToCart();
    assert.equal(await evaluate('document.querySelector(".customer-cart-checkout").disabled'), true);
    await has('Có sản phẩm hết hàng hoặc không còn bán');
    assert.equal(await evaluate('document.querySelector(".customer-cart-checkout").getAttribute("aria-describedby")'), 'cart-checkout-reason');
    await shot(`cart-disabled-${width}`);
    checks.push(`${width}: "Thanh toán" disabled with a reason for an empty cart and an unavailable line`);
  }
  assert.deepEqual(checkoutCalls(), [], 'mock mode never calls a checkout or payment endpoint');
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures, mock checkout)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0, evidence }, null, 2));
} catch (error) {
  const context = ws ? await evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(0,1200)})').catch(() => null) : null;
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, context }, null, 2));
  process.exitCode = 1;
} finally {
  closing = true;
  try { await call('Browser.close'); } catch {}
  ws?.close();
  if (chrome.exitCode === null) await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-customer-checkout-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
