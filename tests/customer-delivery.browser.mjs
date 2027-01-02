// Home delivery in the checkout and the Store Admin's map, with a fake Google. Nothing leaves this computer.
// Run Vite with VITE_GOOGLE_MAPS_KEY=fixture-key (any text: the real script is never requested), then set PASPM_TEST_ORIGIN and
// CUSTOMER_TEST_CHROME and run with `node --import tsx`. PASPM_DELIVERY_PICTURES=<folder> also saves pictures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';
import { messages } from '../src/i18n/messages.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const pictures = process.env.PASPM_DELIVERY_PICTURES;
const KEY = 'fixture-key';
const profile = mkdtempSync(join(tmpdir(), 'paspm-delivery-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---- The fake Google. `geo` in the page decides how a position is answered: 'ok', 'fail', or 'hold' until releaseGeo().
const fakeGoogle = `(() => {
  const C = (longText, ...types) => ({ longText, types });
  const HN = C('Hà Nội', 'administrative_area_level_1'), HCM = C('Thành phố Hồ Chí Minh', 'administrative_area_level_1');
  const places = {
    near: { text: '12 Phố Mẫu, Ba Đình, Hà Nội', at: [21.035, 105.82], parts: [C('12', 'street_number'), C('Phố Mẫu', 'route'), C('Phường Ba Đình', 'sublocality_level_1'), HN] },
    far: { text: '88 Đường Thử, Ngọc Hà, Hà Nội', at: [21.09, 105.82], parts: [C('88', 'street_number'), C('Đường Thử', 'route'), C('Ngọc Hà', 'administrative_area_level_3'), HN] },
    old: { text: '5 Ngõ Cũ, Cống Vị, Hà Nội', at: [21.036, 105.81], parts: [C('5', 'street_number'), C('Ngõ Cũ', 'route'), C('Phường Cống Vị', 'sublocality_level_1'), C('Ba Đình', 'administrative_area_level_2'), HN] },
  };
  const f = window.fake = { geo: 'ok', held: [], asked: [], searches: [], maps: [], pins: [], geoAnswer: null };
  f.releaseGeo = () => f.held.splice(0).forEach(go => go());
  const point = ([lat, lng]) => ({ toJSON: () => ({ lat, lng }) });
  class Listen { on = {}; addListener(name, go) { this.on[name] = go; return { remove: () => { delete this.on[name]; } }; } }
  const maps = {
    Map: class extends Listen {
      constructor(node, options) { super(); this.node = node; f.maps.push(this); node.style.cssText = 'position:relative;overflow:hidden;background:repeating-linear-gradient(0deg,#e7efe3 0 38px,#fff 38px 44px),#e7efe3';
        node.insertAdjacentHTML('beforeend', '<span style="position:absolute;left:8px;bottom:6px;font:12px sans-serif;color:#333">Google (fixture)</span>'); }
      setCenter(value) { this.center = value; } setZoom(value) { this.zoom = value; } getZoom() { return this.zoom ?? 5; }
      tap(lat, lng) { this.on.click?.({ latLng: point([lat, lng]) }); }
    },
    marker: { AdvancedMarkerElement: class extends Listen {
      constructor(options) { super(); Object.assign(this, options); f.pins.push(this); this.dot = document.createElement('i'); this.dot.dataset.pin = ''; this.dot.style.cssText = 'position:absolute;left:50%;top:45%;width:18px;height:18px;border-radius:50% 50% 50% 0;rotate:-45deg;background:#c5221f'; this._map?.node.append(this.dot); }
      set map(value) { this._map = value; if (!value) this.dot?.remove(); } get map() { return this._map; }
      drag(lat, lng) { this.position = point([lat, lng]); this.on.dragend?.(); }
    } },
    places: { AutocompleteSessionToken: class {}, AutocompleteSuggestion: { fetchAutocompleteSuggestions: async request => {
      f.searches.push(request.input);
      return { suggestions: Object.values(places).map(place => ({ placePrediction: { text: { toString: () => place.text }, toPlace: () => ({ fetchFields: async function () { this.location = point(place.at); this.addressComponents = place.parts; } }) } })) };
    } } },
    Geocoder: class { geocode({ location }) {
      f.asked.push(location); const answer = f.geoAnswer;
      const give = () => { const place = answer ?? (location.lat > 15 ? places.far : { parts: [C('7', 'street_number'), C('Đường Nam', 'route'), C('Phường Sài Gòn', 'administrative_area_level_3'), HCM] });
        return { results: [{ types: ['plus_code'], address_components: [] }, { types: ['street_address'], address_components: place.parts.map(({ longText, types }) => ({ long_name: longText, short_name: longText, types })) }] }; };
      if (f.geo === 'fail') return Promise.reject(Object.assign(new Error('fixture'), { code: 'ZERO_RESULTS' }));
      return f.geo === 'hold' ? new Promise(done => f.held.push(() => done(give()))) : Promise.resolve(give());
    } },
    importLibrary: async name => maps[name] ?? maps,
  };
  window.google = { maps };
  const ready = new URL(document.currentScript.src).searchParams.get('callback');
  if (ready) setTimeout(() => window[ready]());
})()`;

// ---- Fictional Store data.
const store = { storeSlug: 'demo-a', name: 'Fixture Coffee', industry: 'FOOD_BEVERAGE', iconUrl: null, bannerUrl: null, productCount: 1 };
const items = [{ itemId: 1, productId: 11, name: 'Fixture Beans', imageUrl: null, unit: 'bag', quantity: 2, unitPrice: 100000, discountAmount: 0, lineTotal: 200000, state: 'AVAILABLE' }];
const contact = { fullName: 'Demo Shopper', phone: '0900000000', email: 'demo@example.invalid', note: null };
const provinces = [{ code: '01', name: 'Thành phố Hà Nội' }, { code: '79', name: 'Thành phố Hồ Chí Minh' }];
const wards = { '01': [{ code: '00004', name: 'Phường Ba Đình' }, { code: '00008', name: 'Phường Ngọc Hà' }], 79: [{ code: '26740', name: 'Phường Sài Gòn' }] };
const minutes = value => new Date(Date.now() + value * 60_000).toISOString();
const profileOf = () => ({ storeId: 7, name: 'Fixture Store', slug: 'demo-a', industry: 'FOOD_BEVERAGE', status: 'ACTIVE', address: 'Old free text address', phone: '0900000000', iconUrl: null, bannerUrl: null, version: 1,
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', deactivatedAt: null, delivery: { enabled: false, provinceCode: null, wardCode: null, street: null, latitude: null, longitude: null } });

let role = 'END_CUSTOMER', googleAnswers = true, keyless = false, directoryFails = false, saved = null, order = null;
const quotes = [], unexpected = [], errors = [], google = [];
let staleOnce = false, movedStore = false, orderAttempts = 0, lastOrderMethod = '';
function answer(path, method, body) {
  if (path === '/api/auth/refresh' || path === '/api/auth/login') return [200, { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' }];
  if (path === '/api/auth/me' || path === '/api/users/me') return [200, { userId: 12, name: 'Demo Shopper', email: 'demo@example.invalid', roleCode: role, storeId: role === 'END_CUSTOMER' ? null : 7, status: 'ACTIVE', emailVerified: true }];
  if (path === '/api/notifications/unread-count') return [200, { unreadCount: 0 }];
  if (path === '/api/notifications') return [200, { items: [], page: 0, pageSize: 20, totalElements: 0 }];
  if (path === '/api/public/provinces') return directoryFails ? [503, {}] : [200, provinces];
  const list = path.match(/^\/api\/public\/provinces\/(\d+)\/wards$/);
  if (list) return wards[list[1]] ? [200, wards[list[1]]] : [404, {}];
  if (path === '/api/store/profile' && method === 'GET') return [200, saved ? { ...profileOf(), version: 2, address: 'Saved', delivery: saved } : profileOf()];
  if (path === '/api/store/profile') {
    assert.deepEqual(Object.keys(body.delivery).sort(), ['enabled', 'latitude', 'longitude', 'provinceCode', 'street', 'wardCode']);
    saved = body.delivery; return [200, { ...profileOf(), version: 2, address: 'Saved', delivery: saved }];
  }
  if (path === '/api/storefront/stores') return [200, [store]];
  const rest = path.replace('/api/storefront/demo-a', '');
  if (rest === '/cart') return [200, { cartId: 9, store, version: 1, currency: 'VND', updatedAt: null, items, subtotal: 200000, savings: 0 }];
  if (/shelf|shelves|related/.test(rest)) return [200, []];
  if (rest === '/suggestions') return [200, { forYou: [], buyAgain: [] }];
  if (rest === '/interactions') return [202, {}];
  if (rest === '/products') return [200, { items: [], page: 0, pageSize: 20, totalElements: 0 }];
  if (rest === '/home') return [200, { store, campaignName: null, fallbackType: 'DEFAULT_CATALOG', catalog: [], highlights: [], zones: [] }];
  if (rest === '/checkout/payment-methods') return [200, ['PAY_AT_PICKUP', 'SEPAY_TRANSFER']];
  if (rest === '/checkout/quotes') {
    if (body) assert.deepEqual(Object.keys(body).sort(), ['latitude', 'longitude', 'method', 'provinceCode', 'street', 'wardCode']);
    quotes.push(body ?? null);
    const km = body ? Math.abs(body.latitude - (movedStore ? 21.13 : 21.03)) * 111.195 : null, fee = km > 5 ? 50000 : 0;
    const name = body && wards[body.provinceCode].find(ward => ward.code === body.wardCode).name;
    return [201, { quoteId: 100 + quotes.length, cartVersion: 1, currency: 'VND', quotedAt: minutes(0), expiresAt: minutes(5), items, subtotal: 200000, savings: 0, totalAmount: 200000 + fee, pickup: { name: store.name, address: '1 Demo Street', phone: '0900000001' },
      deliveryEnabled: true, method: body ? 'DELIVERY' : 'PICKUP', deliveryAddress: body ? [body.street, name, provinces.find(unit => unit.code === body.provinceCode).name].join(', ') : null, distanceKm: km, shippingFee: fee, sent: undefined }];
  }
  if (rest === '/checkout/orders' && method === 'POST') {
    orderAttempts++; lastOrderMethod = body.paymentMethod;
    if (staleOnce) {staleOnce = false; movedStore = true; return [409, {code: 'CHECKOUT_QUOTE_STALE'}];}
    const last = quotes.at(-1), fee = Math.abs(last.latitude - 21.03) * 111.195 > 5 ? 50000 : 0;
    assert.equal(body.quoteId, 100 + quotes.length, 'the order uses the last quote');
    order = { orderId: 40, version: 0, paymentMethod: 'PAY_AT_PICKUP', fulfillmentStatus: 'PENDING_PAYMENT', paymentStatus: 'UNPAID', totalAmount: 200000 + fee, subtotal: 200000, savings: 0, paidAmount: 0, currency: 'VND', createdAt: minutes(0), expiresAt: minutes(15),
      items, contact, method: 'DELIVERY', shippingFee: fee, distanceKm: 6.1372, deliveryAddress: last.street + ', Phường Ngọc Hà, Thành phố Hà Nội', pickup: { name: store.name, address: '1 Demo Street', phone: '0900000001' }, history: [{ status: 'PENDING_PAYMENT', time: minutes(0), actor: 'CUSTOMER', reason: null, note: null }] };
    return [201, order];
  }
  if (rest === '/checkout/orders') return [200, order ? [order] : []];
  if (rest === '/checkout/orders/40') return [200, order];
  if (rest === '/checkout/orders/40/payment') return [200, { orderId: 40, paymentMethod: 'PAY_AT_PICKUP', paymentStatus: 'UNPAID', fulfillmentStatus: 'PENDING_PAYMENT' }];
}

// ---- Chrome.
let id = 0, ws; const waiting = new Map();
const call = (method, params = {}) => new Promise((resolve, reject) => {
  const key = ++id, timer = setTimeout(() => { waiting.delete(key); reject(new Error('CDP timeout: ' + method)); }, 15000);
  waiting.set(key, { resolve, reject, timer }); ws.send(JSON.stringify({ id: key, method, params }));
});
async function respond({ requestId, request, responseStatusCode }) {
  const where = new URL(request.url);
  const send = (responseCode, type, text, extra = []) => call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: type }, ...extra], body: Buffer.from(text).toString('base64') });
  if (where.hostname === 'maps.googleapis.com') {
    google.push(where);
    return googleAnswers ? send(200, 'text/javascript', fakeGoogle) : call('Fetch.failRequest', { requestId, errorReason: 'ConnectionFailed' });
  }
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(where.hostname)) return call('Fetch.continueRequest', { requestId });
  if (where.origin !== origin) return call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  // A build without a key: Vite writes the key into the module, so it is taken out on the way.
  if (keyless && where.pathname === '/src/features/maps.ts') return send(200, 'text/javascript', (await (await fetch(request.url)).text()).replaceAll(KEY, ''));
  if (!where.pathname.startsWith('/api/')) return call('Fetch.continueRequest', { requestId });
  const [status, body] = answer(where.pathname, request.method, request.postData ? JSON.parse(request.postData) : undefined) ?? [];
  if (!status) unexpected.push(request.method + ' ' + where.pathname);
  return send(status ?? 500, 'application/json', JSON.stringify(body ?? {}), where.pathname.startsWith('/api/auth/') ? [{ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Lax' }] : []);
}
const evaluate = async expression => {
  const value = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (value.exceptionDetails) throw new Error((value.exceptionDetails.exception?.description || value.exceptionDetails.text) + '\n' + expression.slice(0, 300));
  return value.result?.value;
};
async function until(expression, label = expression) {
  for (const end = Date.now() + 5000; Date.now() < end; await sleep(40)) if (await evaluate(expression).catch(() => false)) return;
  throw new Error(`UI timeout: ${label}\n` + JSON.stringify({ unexpected, form: await evaluate(form), text: await evaluate('(document.querySelector("dialog[open]") ?? document.body).innerText.slice(0, 1500)') }, null, 1));
}
const size = (width, height = 900) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
const go = async (path, ready) => { await evaluate('window.__old = 1'); await call('Page.navigate', { url: origin + path }); await until(`!window.__old && document.readyState === 'complete' && (${ready})`, path); };

// Google knows the district but no ward: the message names the district alone.
const noWard = `{parts: [{longText:'5',types:['street_number']},{longText:'Ngõ Cũ',types:['route']},{longText:'Quận 2',types:['administrative_area_level_2']},{longText:'Hà Nội',types:['administrative_area_level_1']}]}`;
const districtAlone = { en: 'Google gave an old address: Quận 2. Please choose the new ward or commune.', vi: 'Google ghi địa chỉ cũ: Quận 2. Vui lòng chọn phường, xã mới.' };
let language = 'en';
const t = key => messages[key][language === 'vi' ? 1 : 0];
const shows = value => `document.body.innerText.includes(${JSON.stringify(value)})`;
const count = value => `document.body.innerText.split(${JSON.stringify(value)}).length - 1`;
const button = name => `[...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button')].find(b => b.checkVisibility() && b.innerText.trim() === ${JSON.stringify(name)})`;
const click = name => evaluate(`(() => { const b = ${button(name)}; if (!b) throw new Error('no button ' + ${JSON.stringify(name)}); b.click(); })()`);
// The fields in the order of the page: province, ward, street; plus whether the map has a pin.
const form = `(() => { const s = [...document.querySelectorAll('select')], street = document.querySelector('input[autocomplete="address-line1"]');
  const name = e => e?.selectedOptions[0]?.value ? e.selectedOptions[0].text : ''; return { province: name(s.find(e => /rovince|ỉnh/.test(e.parentElement.innerText))), ward: name(s.find(e => /^(Ward|Phường)/.test(e.parentElement.innerText))), street: street?.value, pin: !!document.querySelector('[data-pin]') }; })()`;
const filled = (province, ward, street, pin = true) => until(`JSON.stringify(${form}) === ${JSON.stringify(JSON.stringify({ province, ward, street, pin }))}`, `form is ${province} | ${ward} | ${street} | pin ${pin}`);
const type = async (selector, value) => { await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); e.select(); })()`); await call('Input.insertText', { text: value }); };
const street = 'input[autocomplete="address-line1"]', search = '[role=combobox]';
const press = async (key, code) => { for (const kind of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type: kind, key, code: key, windowsVirtualKeyCode: code, ...(key === 'Enter' && kind === 'keyDown' ? { text: '\r' } : {}) }); };
const pick = (label, value) => evaluate(`(() => { const e = [...document.querySelectorAll('select')].find(s => s.parentElement.innerText.startsWith(${JSON.stringify(label)})); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const suggestions = value => type(search, value).then(() => until(`document.querySelectorAll('[role=option]').length === 3`, 'three suggestions'));
const price = () => `${button(t('delivery.calculate'))}`;
async function shot(name, width, selector) {
  if (!pictures) return;
  await size(width, width < 768 ? 844 : 900); await sleep(150);
  if (selector) await evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center' })`);
  mkdirSync(pictures, { recursive: true });
  writeFileSync(join(pictures, `${name}-${language}-${width}.png`), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await size(1280);
}
const fits = async label => { for (const width of [1280, 768, 390, 320]) { await size(width); await sleep(60);
  const wide = await evaluate(`[document.documentElement, document.querySelector('dialog[open]'), document.querySelector('.customer-checkout-body')].filter(Boolean).filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className || e.tagName)`);
  assert.deepEqual(wide, [], `${label} ${width} px has no sideways scroll`); } await size(1280); };
async function open() {
  await go('/cart?store=demo-a', `!!document.querySelector('.customer-checkout-open:not(:disabled)')`);
  await evaluate(`document.querySelector('.customer-checkout-open').click()`);
  await until(`!!document.querySelector('.customer-checkout-dialog[open]')`, 'the checkout opens');
  assert.equal(await evaluate(`document.querySelectorAll('[name=fulfillment]')[0].checked`), true, 'pickup is chosen first');
}
const deliver = async () => { await evaluate(`document.querySelectorAll('[name=fulfillment]')[1].click()`); await until(`!!document.querySelector('${search}')`); };
const pinned = () => until('fake.maps.length > 0 && !!fake.maps.at(-1).on.click', 'the map is ready');
const speak = async value => { language = value; await evaluate(`localStorage.setItem('paspm.language', '${value}')`); };

const passed = [], failed = [];
async function check(name, run) {
  try { await run(); passed.push(name); } catch (error) { failed.push(name + ': ' + error.message); }
}

try {
  const key = await (await fetch(origin + '/src/features/maps.ts')).text();
  assert.ok(key.includes(KEY), 'Start Vite with VITE_GOOGLE_MAPS_KEY=' + KEY);
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data), known = waiting.get(message.id);
    if (known) { waiting.delete(message.id); clearTimeout(known.timer); message.error ? known.reject(new Error(message.error.message)) : known.resolve(message.result); }
    else if (message.method === 'Fetch.requestPaused') void respond(message.params).catch(error => { if (!/Invalid InterceptionId/.test(error.message)) errors.push(error.message); });
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
  });
  await call('Page.enable'); await call('Runtime.enable'); await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await size(1280); await call('Page.navigate', { url: origin + '/' }); await until('document.readyState === "complete"');
  // The app restores a session only when this cookie is there.
  await evaluate(`localStorage.setItem('paspm.language', 'en'); document.cookie = 'PASPM-CSRF=fixture-csrf; path=/; SameSite=Lax'`);

  for (const value of ['en', 'vi']) {
    await speak(value);
    const HN = 'Thành phố Hà Nội', km = value === 'vi' ? '6,7 km' : '6.7 km';
    await check(value + ' suggestion by mouse, free delivery', async () => {
      await open(); await deliver(); await pinned();
      await until(shows(t('delivery.position'))); await shot('checkout-empty', 1280); await shot('checkout-empty', 390, search);
      assert.equal(await evaluate(`${price()}.disabled`), true, 'no price without a position');
      await suggestions('pho mau'); await shot('checkout-suggestions', 390, search);
      assert.ok(await evaluate(shows('Google Maps')), 'the suggestions name Google');
      await evaluate(`document.querySelectorAll('[role=option]')[0].click()`);
      await filled(HN, 'Phường Ba Đình', '12 Phố Mẫu'); await shot('checkout-chosen', 1280); await shot('checkout-chosen', 320, search);
      await click(t('delivery.calculate')); await until(shows('0,6 km'.replace(',', value === 'vi' ? ',' : '.')), 'the distance with one decimal');
      assert.match(await evaluate(`document.querySelector('.customer-checkout-grand-total').innerText`), /200\.000/);
      assert.deepEqual(quotes.at(-1), { method: 'DELIVERY', street: '12 Phố Mẫu', provinceCode: '01', wardCode: '00004', latitude: 21.035, longitude: 105.82 });
    });
    await check(value + ' suggestion by keyboard, paid delivery, order', async () => {
      await open(); await deliver(); await suggestions('duong thu');
      await press('ArrowDown', 40); await press('ArrowDown', 40);
      assert.equal(await evaluate(`document.getElementById(document.querySelector('${search}').getAttribute('aria-activedescendant')).getAttribute('aria-selected')`), 'true');
      await press('Enter', 13); await filled(HN, 'Phường Ngọc Hà', '88 Đường Thử');
      await click(t('delivery.calculate')); await until(shows(km), 'the distance with one decimal');
      assert.match(await evaluate(`document.querySelector('.customer-checkout-grand-total').innerText`), /250\.000/);
      for (const width of [1280, 768, 390, 320]) await shot('checkout-priced', width, '.customer-checkout-totals'); await fits('priced checkout');
      await evaluate(`(() => { const set = (n, v) => { const e = document.querySelector('[name=' + n + ']'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }; set('fullName', 'Demo Shopper'); set('phone', '0900000000'); set('email', 'demo@example.invalid'); })()`);
      await click(t('checkout.place')); await until(shows(t('delivery.address')), 'the order page');
      await until(shows(value === 'vi' ? '6,2 km' : '6.2 km'), 'the order shows one decimal');
      assert.ok(!await evaluate(shows('6.1372'))); await fits('order page'); await shot('order-placed', 1280); await shot('order-placed', 390);
    });
    await check(value + ' old address with a district and no ward', async () => {
      await open(); await deliver(); await pinned();
      await evaluate(`fake.geoAnswer = ${noWard}; fake.maps.at(-1).tap(21.03, 105.82)`);
      await filled(HN, '', '5 Ngõ Cũ'); await until(shows(districtAlone[value]), 'only the district is named');
      await shot('checkout-old-district', 390, '[data-pin]'); await fits('old district');
    });
    await check(value + ' pin, geocoding failure and map failure texts', async () => {
      await open(); await deliver(); await pinned();
      await evaluate('fake.maps.at(-1).tap(21.05, 105.83)'); await filled(HN, 'Phường Ngọc Hà', '88 Đường Thử');
      await evaluate(`fake.geo = 'fail'; fake.pins.at(-1).drag(21.06, 105.84)`); await until(shows(t('delivery.noAddress')), 'the failure is told');
      assert.equal(await evaluate('fake.pins.at(-1).position.lat'), 21.06, 'the position stays'); await shot('checkout-no-address', 390, '[data-pin]');
      await type(street, '9 Typed Road'); await filled(HN, 'Phường Ngọc Hà', '9 Typed Road');
      assert.equal(await evaluate(`${price()}.disabled`), false, 'a typed address with a position can be priced');
      googleAnswers = false; await open(); await deliver(); await until(shows(t('delivery.maps')));
      await shot('checkout-map-failed', 390, search); await fits('failed map'); await shot('checkout-map-failed', 1280);
    });
    googleAnswers = true;
  }
  await speak('en');
  const HN = 'Thành phố Hà Nội', far = ['Phường Ngọc Hà', '88 Đường Thử'];

  await check('typing a new search keeps the chosen position', async () => {
    await open(); await deliver(); await suggestions('pho'); await evaluate(`document.querySelectorAll('[role=option]')[0].click()`); await filled(HN, 'Phường Ba Đình', '12 Phố Mẫu'); await until(shows(t('delivery.checkWard')));
    await type(search, 'another street'); await sleep(500); await filled(HN, 'Phường Ba Đình', '12 Phố Mẫu');
    await press('Escape', 27); assert.ok(await evaluate(`!!document.querySelector('.customer-checkout-dialog[open]')`), 'Escape closes the list, not the checkout');
    assert.equal(await evaluate(`${price()}.disabled`), false);
  });
  await check('no clear ward is left empty and asked for', async () => {
    await open(); await deliver(); await suggestions('ngo cu'); await evaluate(`document.querySelectorAll('[role=option]')[2].click()`);
    await filled(HN, '', '5 Ngõ Cũ'); await until(shows('Phường Cống Vị, Ba Đình'));  assert.equal(await evaluate(`${price()}.disabled`), true);
    await pick('Ward', '00004'); await filled(HN, 'Phường Ba Đình', '5 Ngõ Cũ'); assert.equal(await evaluate(`${price()}.disabled`), false);
  });
  await check('a manual ward change asks for a pin check until the pin moves', async () => {
    await pick('Ward', '00008');
    await until(shows('The delivery fee uses the map pin. Please check the pin matches the address.'));
    await evaluate('fake.maps.at(-1).tap(21.05, 105.83)');
    await filled(HN, 'Phường Ngọc Hà', '88 Đường Thử');
    assert.ok(!await evaluate(shows('The delivery fee uses the map pin. Please check the pin matches the address.')));
  });
  await check('another province removes the position', async () => {
    await pick('Province', '79'); await filled('Thành phố Hồ Chí Minh', '', '88 Đường Thử', false); await until(shows(t('delivery.position')));
  });
  await check('a slow answer never replaces a newer choice or typed text', async () => {
    await open(); await deliver(); await pinned();
    await evaluate(`fake.geo = 'hold'; fake.maps.at(-1).tap(21.05, 105.83)`); await until(shows(t('delivery.finding')), 'the page says it is looking');
    assert.equal(await evaluate(`${price()}.disabled`), true, 'no price while the address is being found');
    await type(street, 'Typed meanwhile'); await evaluate('fake.releaseGeo()'); await sleep(200);
    await filled('', '', 'Typed meanwhile');
    await evaluate(`fake.maps.at(-1).tap(10.78, 106.7)`); await until('fake.held.length === 1'); await evaluate(`fake.slow = fake.held.splice(0)[0]; fake.geo = 'ok'; fake.maps.at(-1).tap(21.06, 105.84)`);
    await filled(HN, ...far); await evaluate('fake.slow()'); await sleep(200); await filled(HN, ...far);
    // Leaving delivery and coming back: the old answer is for a form that is gone.
    await evaluate(`fake.geo = 'hold'; fake.maps.at(-1).tap(10.78, 106.7)`); await until('fake.held.length === 1');
    await evaluate(`document.querySelectorAll('[name=fulfillment]')[0].click()`); await deliver(); await evaluate('fake.releaseGeo()'); await sleep(200);
    assert.notEqual((await evaluate(form)).province, 'Thành phố Hồ Chí Minh'); assert.ok(!await evaluate(shows(t('delivery.finding'))));
  });
  await check('my location: only after a click, allowed', async () => {
    await call('Browser.grantPermissions', { origin, permissions: ['geolocation'] }); await call('Emulation.setGeolocationOverride', { latitude: 21.07, longitude: 105.85, accuracy: 10 });
    await open(); await deliver(); await pinned(); await sleep(200); await filled('', '', '', false);
    await click(t('delivery.locate')); await filled(HN, ...far); assert.deepEqual(await evaluate('fake.asked.at(-1)'), { lat: 21.07, lng: 105.85 });
  });
  await check('my location: denied', async () => {
    await call('Browser.setPermission', { origin, permission: { name: 'geolocation' }, setting: 'denied' });
    await open(); await deliver(); await pinned(); await click(t('delivery.locate')); await until(shows(t('delivery.denied'))); await filled('', '', '', false);
  });
  await check('an address changed after the price needs a new price', async () => {
    await open(); await deliver(); await suggestions('thu'); await evaluate(`document.querySelectorAll('[role=option]')[1].click()`); await filled(HN, ...far);
    await click(t('delivery.calculate')); await until(shows('6.7 km')); await type(street, '90 Đường Thử'); await until(`!${shows('6.7 km')} && !!${price()} && !${button(t('checkout.place'))}`, 'the old price is gone');
    assert.ok(!await evaluate(`!!document.querySelector('.customer-checkout-grand-total')`)); const before = quotes.length; await click(t('delivery.calculate')); await until(shows('90 Đường Thử, Phường Ngọc Hà')); assert.equal(quotes.length, before + 1);
    await evaluate(`document.querySelectorAll('[name=fulfillment]')[0].click()`); await click(t('checkout.refreshPrice')); await until(`!!${button(t('checkout.place'))}`); assert.equal(quotes.at(-1), null, 'pickup sends no address');
  });
  await check('a new price keeps the chosen payment method', async () => {
    const chosen = `[...document.querySelectorAll('[name=checkout-payment-method]')].findIndex(e => e.checked)`;
    await open(); await deliver(); await suggestions('thu'); await evaluate(`document.querySelectorAll('[role=option]')[1].click()`); await filled(HN, ...far);
    assert.equal(await evaluate(chosen), 0); await evaluate(`document.querySelectorAll('[name=checkout-payment-method]')[1].click()`);
    await click(t('delivery.calculate')); await until(shows('6.7 km')); assert.equal(await evaluate(chosen), 1, 'bank transfer is still chosen');
  });
  await check('a stale delivery quote shows the new fee and keeps the payment choice', async () => {
    movedStore = false; await open(); await deliver(); await suggestions('pho');
    await evaluate(`document.querySelectorAll('[role=option]')[0].click()`); await filled(HN, 'Phường Ba Đình', '12 Phố Mẫu');
    await evaluate(`document.querySelectorAll('[name=checkout-payment-method]')[1].click()`);
    await click(t('delivery.calculate')); await until(shows('0.6 km'));
    await evaluate(`(() => { const e=document.querySelector('[name=phone]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0900000000'); e.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    staleOnce=true; const attempts=orderAttempts; await click(t('checkout.place'));
    await until(shows(t('checkout.stale'))); await until(shows('10.6 km'));
    assert.equal(orderAttempts, attempts+1, 'a new quote is not an order');
    assert.equal(lastOrderMethod, 'SEPAY_TRANSFER');
    assert.equal(await evaluate(`document.querySelectorAll('[name=checkout-payment-method]')[1].checked`), true);
    assert.ok(await evaluate(`document.querySelector('.customer-checkout-grand-total').innerText.includes('250.000')`));
    assert.ok(await evaluate(`!!${button(t('checkout.place'))} && !${button(t('checkout.place'))}.disabled`), 'the customer must confirm again');
    movedStore=false;
  });
  await check('after one failed load the customer tries again without a reload', async () => {
    googleAnswers = false; await open(); await deliver(); await until(shows(t('delivery.maps'))); await evaluate('window.__same = 1');
    googleAnswers = true; await click(t('common.tryAgain')); await pinned(); assert.equal(await evaluate('window.__same'), 1); assert.ok(!await evaluate(shows(t('delivery.maps'))));
    await evaluate('fake.maps.at(-1).tap(21.05, 105.83)'); await filled(HN, ...far);
  });
  await check('a failed address list can be loaded again', async () => {
    directoryFails = true; await open(); await deliver(); await until(shows(t('delivery.directory'))); directoryFails = false;
    await click(t('common.tryAgain')); await until(`document.querySelectorAll('.customer-checkout-dialog select')[0].options.length === 3`); assert.ok(!await evaluate(shows(t('delivery.directory'))));
  });
  await check('a key that Google refuses', async () => {
    await open(); await deliver(); await pinned(); await evaluate('window.gm_authFailure()'); await until(shows(t('delivery.maps'))); assert.ok(!await evaluate(`!!${button(t('common.tryAgain'))}`), 'trying again cannot help');
  });
  await check('without a key: told once, no request, pickup works', async () => {
    keyless = true; const asked = google.length; await open(); await deliver(); await until(shows(t('delivery.maps'))); assert.equal(await evaluate(count(t('delivery.maps'))), 1);
    assert.ok(!await evaluate(`!!${button(t('common.tryAgain'))}`)); assert.equal(google.length, asked); await shot('checkout-no-key', 390, search);
    await evaluate(`document.querySelectorAll('[name=fulfillment]')[0].click()`); await until(`!!${button(t('checkout.place'))} && !${button(t('checkout.place'))}.disabled`); keyless = false;
  });
  await check('Google is asked with a callback and only for what is used', async () => {
    const params = google.at(-1).searchParams;
    assert.equal(params.get('loading'), 'async'); assert.ok(params.get('callback')); assert.equal(params.get('key'), KEY); assert.deepEqual(params.get('libraries').split(',').sort(), ['geocoding', 'marker', 'places']);
    const kept = await evaluate('JSON.stringify([{ ...localStorage }, { ...sessionStorage }])'); assert.ok(!/21\.0|Phố Mẫu|Đường Thử/.test(kept), 'nothing of an address is stored');
  });

  // ---- Store Admin
  role = 'STORE_ADMIN';
  await check('store map: a pin fills the address, typed text wins over a slow answer', async () => {
    await go('/store/profile', shows('Contact information')); await until(shows('Home delivery: Off')); await shot('store-profile', 1280);
    await evaluate(`[...document.querySelectorAll('button')].find(b => /^Edit/.test(b.innerText.trim()) && b.checkVisibility()).click()`);
    await click('Set store location and delivery'); await pinned();
    await evaluate(`fake.geoAnswer = {parts: [{longText:'5',types:['street_number']},{longText:'Ngõ Cũ',types:['route']},{longText:'Phường An Phú',types:['administrative_area_level_3']},{longText:'Quận 2',types:['administrative_area_level_2']},{longText:'Hà Nội',types:['administrative_area_level_1']}]}; fake.maps.at(-1).tap(21.03,105.82)`);
    await filled(HN, '', '5 Ngõ Cũ'); await until(shows('Phường An Phú, Quận 2'));
    await evaluate(`fake.geoAnswer = null; fake.maps.at(-1).tap(21.03, 105.82)`); await filled(HN, ...far); await until(shows(t('delivery.checkWard'))); await shot('store-profile-map', 1280, '[data-pin]'); await shot('store-profile-map', 390, '[data-pin]'); await shot('store-profile-map', 768, '[data-pin]'); await shot('store-profile-map', 320, '[data-pin]');
    await fits('store profile');
    await evaluate(`fake.geo = 'hold'; fake.pins.at(-1).drag(10.78, 106.7)`); await until('fake.held.length === 1'); assert.equal(await evaluate(`[...document.querySelectorAll('button[type=submit]')].find(b => b.checkVisibility()).disabled`), true, 'no saving while the address is being found');
    await type(street, '1 Typed Street'); await evaluate('fake.releaseGeo()'); await sleep(200); await filled(HN, far[0], '1 Typed Street');
    await evaluate(`fake.geo = 'fail'; fake.pins.at(-1).drag(21.031, 105.821)`); await until(shows(t('delivery.noAddress'))); await filled(HN, far[0], '1 Typed Street');
    await evaluate(`document.querySelector('fieldset input[type=checkbox]').click()`); await evaluate(`[...document.querySelectorAll('button[type=submit]')].find(b => b.checkVisibility()).click()`); await until(shows('Home delivery: On'));
    assert.deepEqual(saved, { enabled: true, provinceCode: '01', wardCode: '00008', street: '1 Typed Street', latitude: 21.031, longitude: 105.821 });
  });
  // Staff pages are always English.
  await check('store map: a district without a ward', async () => {
    await go('/store/profile', shows('Contact information'));
    await evaluate(`[...document.querySelectorAll('button')].find(b => /^Edit/.test(b.innerText.trim()) && b.checkVisibility()).click()`);
    await until(`!!document.querySelector('input[autocomplete="address-line1"]') || !!${button('Set store location and delivery')}`, 'the form is open');
    if (await evaluate(`!!${button('Set store location and delivery')}`)) await click('Set store location and delivery');
    await pinned(); await evaluate(`fake.geoAnswer = ${noWard}; fake.maps.at(-1).tap(21.03, 105.82)`);
    await until(shows(districtAlone.en), 'only the district is named');
  });
  await check('store map: retry after a failed load', async () => {
    googleAnswers = false; await go('/store/profile', shows('Contact information')); await evaluate(`[...document.querySelectorAll('button')].find(b => /^Edit/.test(b.innerText.trim()) && b.checkVisibility()).click()`);
    await until(shows('Map unavailable. Enter latitude and longitude below.')); googleAnswers = true; await click('Try again'); await pinned();
  });

  for (const line of failed) process.stdout.write('FAIL ' + line + '\n');
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); assert.equal(failed.length, 0, `${failed.length} of ${failed.length + passed.length} checks failed`);
  process.stdout.write(`PASS: ${passed.length} checks of home delivery with a fake Google.\n`);
} finally {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ id: 1e6, method: 'Browser.close' }));
  await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(3000)]);
  chrome.kill();
  await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else chrome.once('exit', resolve); });
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
