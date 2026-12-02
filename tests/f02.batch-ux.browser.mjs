// Fixture browser checks only; start Vite, then node --import tsx tests/f02.batch-ux.browser.mjs.
// This is not E2E against a running Backend.
// All /api requests are intercepted before navigation. No real backend writes.
import assert from 'node:assert/strict';
import { batchView } from './f02.batch-fixtures.mjs';
import { storefrontFixture } from './storefront.fixtures.ts';
import { makePng, samplePngBase64 } from './image-fixtures.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3102';
const base = resolve(tmpdir()), profile = mkdtempSync(join(base, 'paspm-f02-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-f02-preview-'));
const chrome = spawn(process.env.F02_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(done => setTimeout(done, ms));
class CDP {
  id = 0; pending = new Map(); handlers = new Map();
  constructor(ws) {
    this.ws = ws; ws.addEventListener('message', event => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const pending = this.pending.get(data.id); if (!pending) return;
        this.pending.delete(data.id); data.error ? pending.reject(new Error(data.error.message)) : pending.resolve(data.result);
      } else for (const handler of this.handlers.get(data.method) || []) void handler(data.params);
    });
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
      this.pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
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
const calls = [], fulfilled = [], errors = [], unexpected = [], checks = [];
const state = { imageFail: '', role: 'STORE_ADMIN', hold: false, productConflict: '', writeError: '', readError: false, productError: false, empty: false, batchesEmpty: false, categoriesEmpty: false, pickerMany: false, unconfirmedStatus: false, heldSearches: new Set(), heldInventory: new Set(), inventoryErrors: new Set() };
const categories = [{ id: 1, name: 'Dairy', status: 'ACTIVE' }];
const products = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, sku: 'SKU-' + (i + 1), name: 'Fixture product ' + (i + 1), unit: 'Bottle', requiresExpiry: i === 0, category: categories[0], sellingPrice: 12.75, costPrice: 10.25, status: 'ACTIVE', stockQuantity: 100 }));
const batches = [{ id: 9, productId: 1, batchCode: 'BATCH-9', receivedAt: '2026-11-17T02:00:00Z', expiryDate: '2099-12-15', initialQuantity: 100, remainingQuantity: 80, status: 'ACTIVE', pushDay: '2020-12-10', createdAt: '2026-11-17T02:00:00Z', updatedAt: '2026-11-17T02:00:00Z' }];
batches.push({ ...batches[0], id: 19, productId: 2, batchCode: 'NO-EXPIRY-BATCH', expiryDate: null, initialQuantity: 22, remainingQuantity: 22, pushDay: null });
const extraProducts = Array.from({ length: 110 }, (_, index) => ({ ...products[1], id: 1000 + index, sku: 'SKU-EXTRA-' + index, name: 'Warehouse product ' + index }));
const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
const storeToday = ['year','month','day'].map(type=>parts.find(p=>p.type===type).value).join('-');
function dateAfter(days) { const day = new Date(storeToday+'T00:00:00Z'); day.setUTCDate(day.getUTCDate()+days); return day.toISOString().slice(0,10); }
batches[0].remainingQuantity = 10;
for (const [id,batchCode,expiryDate,remainingQuantity,status] of [[29,'SOON',dateAfter(7),40,'ACTIVE'],[30,'EXPIRED',dateAfter(-1),15,'BLOCKED'],[34,'TODAY',storeToday,0,'ACTIVE'],[35,'TOMORROW',dateAfter(1),0,'ACTIVE'],[31,'BLOCKED-SOON',dateAfter(3),25,'BLOCKED'],[32,'EMPTY-SOON',dateAfter(2),0,'ACTIVE'],[33,'LATER',dateAfter(8),10,'ACTIVE']]) batches.push({ ...batches[0], id, batchCode, expiryDate, initialQuantity: remainingQuantity || 10, remainingQuantity, status, pushDay: null });
products[2].requiresExpiry = true;
batches.push({ ...batches[0], id:39, productId:3, batchCode:'SINGLE-159', initialQuantity:159, remainingQuantity:159, expiryDate:dateAfter(5), pushDay:dateAfter(4) });
// This simulates Backend responses inside the intercepted fixture service only.
// Production UI always displays GET inventory-summary values and never calls this function.
function fixtureSummary(productId) {
  const rows = state.batchesEmpty ? [] : batches.filter(b => b.productId === productId).map(batch => batchView(batch, products, storeToday));
  const sum = predicate => rows.filter(predicate).reduce((n,b) => n + b.remainingQuantity, 0);
  return { productId, totalQuantity: sum(() => true), blockedQuantity: sum(b => b.effectiveStatus === 'BLOCKED'),
    expiredQuantity: sum(b => b.effectiveStatus === 'EXPIRED'), sellableQuantity: sum(b => b.effectiveStatus === 'ACTIVE'),
    expiringSoonQuantity: sum(b => b.effectiveStatus === 'ACTIVE' && b.daysToExpiry !== null && b.daysToExpiry >= 0 && b.daysToExpiry <= 7),
    batchesMissingPushDay: rows.filter(b => b.warnings.includes('MISSING_PUSH_DAY')).length };
}
const session = "(await (window.fixtureAuth ??= import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name))).authService";
async function until(expression, label) { const end = Date.now() + 12000; while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); } throw new Error('UI timeout: ' + label); }
async function waitFor(predicate, label) { const end = Date.now() + 12000; while (Date.now() < end) { if (predicate()) return; await sleep(30); } throw new Error('Fixture timeout: ' + label); }
const has = async text => {
  await until('document.body.innerText.toLowerCase().includes(' + JSON.stringify(text.toLowerCase()) + ')', text);
  // Refetch keeps the previous rows mounted; visible text alone no longer means a request finished.
  await until("![...document.querySelectorAll('.f02-table-frame')].some(frame=>frame.getAttribute('aria-busy')==='true')", 'F02 tables settled');
};
async function checkCodeField(label, expected) {
  if(label==='SKU'&&await page.evaluate(`!!document.querySelector('[aria-label="Product overview"]')`)){await until(`document.querySelector('[aria-label="Product overview"]')?.textContent.includes(${JSON.stringify(expected)})`,'Overview SKU');assert.equal(await page.evaluate(`!!document.querySelector('input[aria-label="SKU"]')`),false);return;}
  const selector = 'input[aria-label=' + JSON.stringify(label) + ']';
  await until('document.querySelector(' + JSON.stringify(selector) + ')?.value===' + JSON.stringify(expected), label + ' from Backend or unassigned placeholder');
  assert.equal(await page.evaluate('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + ');return e.readOnly&&!e.disabled&&!e.required&&!e.name&&getComputedStyle(e).backgroundColor!=="rgb(255, 255, 255)"&&e.closest("fieldset").querySelector("input")===e})()'), true, label + ' is a read-only field at the start of the form');
  await page.evaluate('document.querySelector(' + JSON.stringify(selector) + ').focus()');
  await page.call('Input.insertText', { text: 'USER-CANNOT-CHANGE-CODE' });
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(selector) + ').value'), expected, 'User typing cannot change ' + label);
  assert.equal(await page.evaluate('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + ');e.select();return e.value.slice(e.selectionStart,e.selectionEnd)})()'), expected, label + ' can be selected for copying');
}
async function checkFormLabels(expected) {
  for (const [name, label] of Object.entries(expected)) {
    if(name==='SKU'&&await page.evaluate(`!!document.querySelector('[aria-label="Product overview"]')`))continue;
    const selector = '[aria-label=' + JSON.stringify(name) + ']';
    await until('Boolean(document.querySelector(' + JSON.stringify(selector) + '))', 'Form field ' + name);
    const actual = await page.evaluate('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + '),label=e.labels?.[0]||e.closest("label");return [...label.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join("").replace(/\\s+/g," ").trim()})()');
    assert.equal(actual, label, 'Visible label for ' + name);
  }
  assert.equal(await page.evaluate("[...(document.querySelector('dialog[open] form')||document.querySelector('main form')).querySelectorAll('label')].some(e=>e.textContent.includes('(optional)'))"), false, 'No optional suffix in form labels');
}
async function productTab(label){await until(`[...document.querySelectorAll('button[role="tab"]')].some(e=>e.textContent===${JSON.stringify(label)})`,'Product tab ready');await page.evaluate(`[...document.querySelectorAll('button[role="tab"]')].find(e=>e.textContent===${JSON.stringify(label)}).click()`);}
async function click(label) {
  await until("[...([...document.querySelectorAll('dialog[open]')].at(-1)||document).querySelectorAll('button')].some(b=>b.textContent.trim()===" + JSON.stringify(label) + "&&b.getClientRects().length&&!b.disabled&&!b.closest('fieldset[disabled]'))", 'Clickable ' + label);
  await page.evaluate("[...([...document.querySelectorAll('dialog[open]')].at(-1)||document).querySelectorAll('button')].find(b=>b.textContent.trim()===" + JSON.stringify(label) + "&&b.getClientRects().length&&!b.disabled&&!b.closest('fieldset[disabled]')).click()");
}
async function input(label, value, tag = 'input') {
  const selector = tag + '[aria-label=' + JSON.stringify(label) + ']';
  await until("(()=>{const e=document.querySelector(" + JSON.stringify(selector) + ");return Boolean(e&&!e.disabled&&!e.closest('fieldset[disabled]')&&e.getClientRects().length);})()", 'Ready input ' + label);
  if (value && /^\d{4}-\d{2}-\d{2}/.test(value) && await page.evaluate('Boolean(document.querySelector('+JSON.stringify('input[aria-label='+JSON.stringify(label)+'][data-app-date-kind]')+'))')) { const [date,time] = value.split('T'); value = date.split('-').reverse().join('/') + (time ? ' '+time : ''); }
  assert.equal(await page.evaluate("(()=>{const e=document.querySelector(" + JSON.stringify(selector) + ");if(!e||e.disabled)return false;Object.getOwnPropertyDescriptor(" + (tag === 'select' ? 'HTMLSelectElement' : 'HTMLInputElement') + ".prototype,'value').set.call(e," + JSON.stringify(value) + ");e.dispatchEvent(new Event(" + JSON.stringify(tag === 'select' ? 'change' : 'input') + ",{bubbles:true}));return true;})()"), true, label);
}
async function navigate(path) { await page.evaluate('history.pushState({},"",' + JSON.stringify(path) + ');dispatchEvent(new PopStateEvent("popstate"));'); }
async function ariaClick(label) { const selector = 'button[aria-label=' + JSON.stringify(label) + ']'; await until('Boolean(document.querySelector(' + JSON.stringify(selector) + ')&&!document.querySelector(' + JSON.stringify(selector) + ').disabled)', label); await page.evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()'); }
async function productColumnFilter(label, value) { await input(label === 'Category' ? 'Filter by category' : 'Filter by status', value, 'select'); await until("document.querySelector('[aria-label=\"Product table\"]')?.closest('[aria-busy]').getAttribute('aria-busy')==='false'", 'Toolbar filter'); }
async function selectProduct(id, search = 'SKU-' + id) {
  await page.evaluate("document.querySelector('input[aria-label=\"Select product\"]').click()");
  await input('Select product', search);
  await until("Boolean([...document.querySelectorAll('[role=option]')].find(e=>e.id.endsWith('-option-"+id+"')))", 'Product option ' + id);
  await page.evaluate("[...document.querySelectorAll('[role=option]')].find(e=>e.id.endsWith('-option-"+id+"')).click()");
  await until("document.querySelector('input[aria-label=\"Select product\"]').getAttribute('aria-expanded')==='false'", 'Selector closed');
}
async function selectorKey(key) { await page.evaluate("document.querySelector('input[aria-label=\"Select product\"]').dispatchEvent(new KeyboardEvent('keydown',{key:"+JSON.stringify(key)+",bubbles:true,cancelable:true}))"); }
async function batchAction(code, action) { await until("Boolean([...document.querySelectorAll('[aria-label=\"Inventory batch table\"] tbody tr:not(.f02-table-empty)')].find(r=>r.textContent.includes("+JSON.stringify(code)+"))?.querySelector('button:not(:disabled)'))",code+' actions'); await page.evaluate("(()=>{const r=[...document.querySelectorAll('[aria-label=\"Inventory batch table\"] tbody tr:not(.f02-table-empty)')].find(r=>r.querySelector('td')?.textContent==="+JSON.stringify(code)+");[...r.querySelectorAll('button')].find(b=>b.textContent.trim()==="+JSON.stringify(action)+").click()})()"); }
async function summaryValues() { return page.evaluate("Object.fromEntries([...document.querySelectorAll('[aria-label=\"Inventory summary\"] dl>div')].map(e=>[e.querySelector('dt').textContent,Number(e.querySelector('dd').textContent.replaceAll(',',''))]))"); }
async function login(role = 'STORE_ADMIN') {
  state.role = role;
  await page.evaluate('(async()=>{const auth=' + session + ';auth.endLocal();await auth.authenticate("/api/auth/login",{email:"fixture@example.invalid",password:"fixture-only"});})()');
}
async function capture(name) { if (!artifacts) return; const shot = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !(await page.evaluate('Boolean(document.querySelector("dialog[open]"))')) }); writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64')); }
const writes = () => calls.filter(c => !['GET', 'OPTIONS'].includes(c.method) && !c.path.startsWith('/api/auth/'));
async function fixture({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (!path.startsWith('/api/')) return page.call(url.origin === origin && !path.startsWith('/videos/') ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin && !path.startsWith('/videos/') ? {} : { errorReason: 'BlockedByClient' }) });
  if (/^\/api\/public\/products\/\d+\/images\/fixture\.png$/.test(path)) {
    return page.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }],
      body: samplePngBase64 });
  }
  const imageRequest = /^\/api\/products\/\d+\/image$/.test(path);
  const payload = request.postData && !imageRequest ? JSON.parse(request.postData) : undefined;
  calls.push({ path, query: url.search, method, body: payload });
  let body, responseCode = 200, front;
  if (path === '/api/auth/login' || path === '/api/auth/refresh') body = { accessToken: 'fixture-only-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-only-csrf' };
  else if (path === '/api/auth/me') body = { userId: 12, name: 'F02 Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: 1, status: 'ACTIVE', emailVerified: true };
  else if (method !== 'GET') {
    while (state.hold && !closing) await sleep(20);
    if (imageRequest && state.imageFail) { responseCode = 400; body = { error: state.imageFail }; }
    else if (imageRequest) {
      const row = products.find(product => product.id === Number(path.split('/')[3]));
      if (method === 'POST') {
        assert.match(Object.entries(request.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1] || '', /^multipart\/form-data; boundary=/);
        row.imageUrl = '/api/public/products/' + row.id + '/images/fixture.png';
      } else { assert.equal(method, 'DELETE'); row.imageUrl = null; }
      body = row;
    } else if (state.writeError) { responseCode = 400; body = { error: state.writeError }; }
    else if (method === 'DELETE' && /^\/api\/products\/\d+$/.test(path)) {
      assert.equal(payload, undefined);
      if (state.deleteResponse) ({ responseCode, body } = state.deleteResponse);
      else {
        products.splice(products.findIndex(p => p.id === Number(path.split('/').at(-1))), 1);
        responseCode = 204;
      }
    }
    else if (path === '/api/products' || /^\/api\/products\/\d+$/.test(path)) {
      // F02 contract: the form always sends imageUrl and description (PUT replaces the whole product; null clears).
      assert.deepEqual(Object.keys(payload).filter(k=>k!=='confirmSimilarName').sort(), ['name', 'categoryId', 'unit', 'requiresExpiry', 'sellingPrice', 'costPrice', 'status', 'imageUrl', 'description'].sort());
      assert.equal(payload.imageUrl, state.expectedImageUrl ?? null); assert.equal(payload.description, state.expectedDescription ?? null);
      if (state.productConflict === 'sku' || state.productConflict === 'other' || (state.productConflict === 'name' && !payload.confirmSimilarName)) {
        responseCode = 409;
        body = state.productConflict === 'name' ? { error: 'A similar product name exists', code: 'PRODUCT_NAME_CONFIRMATION_REQUIRED', confirmWith: 'confirmSimilarName=true' } : { error: state.productConflict === 'sku' ? 'SKU already exists in this Store' : 'Controlled unrelated conflict' };
      } else {
      assert.equal(Object.hasOwn(payload, 'sku'), false);
      const id = method === 'POST' ? products.length + 1 : Number(path.split('/').at(-1));
      body = { ...products[0], ...payload, id, sku: method === 'POST' ? (state.nextSku || 'SKU-' + String(id).padStart(11, '0')) : products.find(p => p.id === id).sku, category: categories.find(c => c.id === payload.categoryId) || null }; delete body.categoryId;
      if (method === 'POST') { products.unshift(body); state.nextSku = undefined; } else products[products.findIndex(p => p.id === id)] = body;
      }
    } else if (/^\/api\/products\/\d+\/status$/.test(path)) { const row = products.find(p => p.id === Number(path.split('/').at(-2))); Object.assign(row, payload); body = row; }
    else if (path === '/api/categories' || /^\/api\/categories\/\d+(\/status)?$/.test(path)) {
      if (method === 'POST') { body = { ...payload, id: 2 }; categories.push(body); }
      else { body = categories.find(c => c.id === Number(path.split('/')[3])); Object.assign(body, payload); }
    } else if (/^\/api\/products\/\d+\/batches$/.test(path)) {
      assert.equal(method, 'POST'); assert.deepEqual(Object.keys(payload).sort(), ['receivedAt','expiryDate','initialQuantity','pushDay'].sort());
      body = { ...batches[0], ...payload, batchCode: state.nextBatchCode || 'BATCH-20261118-' + String(batches.length + 1).padStart(3, '0'), id: Math.max(...batches.map(b => b.id)) + 1, productId: Number(path.split('/')[3]), remainingQuantity: payload.initialQuantity, status: 'ACTIVE' }; batches.push(body); state.nextBatchCode = undefined;
    } else if (/^\/api\/inventory-batches\/\d+(\/(push-day|expiry-date))?$/.test(path)) {
      body = batches.find(b => b.id === Number(path.split('/')[3]));
      if (method === 'DELETE') { assert.equal(payload, undefined); if(path.endsWith('/expiry-date')) { assert.equal(products.find(p=>p.id===body.productId).requiresExpiry,false); body.expiryDate = null; } else { assert.ok(path.endsWith('/push-day')); body.pushDay = null; } }
      else { assert.equal(method, 'PATCH'); assert.ok(Object.keys(payload).every(key => ['remainingQuantity', 'status', 'pushDay', 'expiryDate'].includes(key))); if(!state.unconfirmedStatus) Object.assign(body, Object.fromEntries(Object.entries(payload).filter(([,v])=>v!==null))); }
    } else { unexpected.push(method + ' ' + path); responseCode = 500; body = { error: 'Unexpected fixture write' }; }
  } else if (state.readError && /batches|inventory-summary/.test(path)) { responseCode = 503; body = { error: 'Controlled read unavailable' }; }
  else if (path === '/api/products' && state.productError) { responseCode = 503; body = { error: 'Controlled product lookup failed' }; }
  else if (path === '/api/products') {
    const search = (url.searchParams.get('search') || '').toLowerCase(), index = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('pageSize') || 20);
    const source = state.pickerMany && size === 20 ? [...products, ...extraProducts] : products;
    const rows = state.empty ? [] : source.filter(p => (p.sku + ' ' + p.name).toLowerCase().includes(search) && (!url.searchParams.get('status') || p.status === url.searchParams.get('status')) && (!url.searchParams.get('categoryId') || String(p.category?.id) === url.searchParams.get('categoryId')));
    const field = url.searchParams.get('sortBy') || 'name', direction = url.searchParams.get('sortDirection') === 'desc' ? -1 : 1;
    rows.sort((a,b)=> { const left=field==='category'?a.category?.name||'':a[field], right=field==='category'?b.category?.name||'':b[field]; return (typeof left==='string'?left.localeCompare(right):Number(left)-Number(right))*direction || a.id-b.id; });
    body = { content: rows.slice(index * size, (index + 1) * size), page: index, pageSize: size, totalElements: rows.length, totalPages: Math.ceil(rows.length / size) };
  } else if (/^\/api\/products\/\d+$/.test(path)) body = products.find(p => p.id === Number(path.split('/').at(-1)));
  else if (path === '/api/categories') body = state.categoriesEmpty ? [] : categories;
  else if (/^\/api\/categories\/\d+$/.test(path)) body = categories.find(c => c.id === Number(path.split('/').at(-1)));
  else if (/^\/api\/products\/\d+\/batches$/.test(path)) body = state.batchesEmpty ? [] : batches.filter(b => b.productId === Number(path.split('/')[3]));
  else if (/^\/api\/products\/\d+\/inventory-summary$/.test(path)) body = fixtureSummary(Number(path.split('/')[3]));
  else if (/^\/api\/inventory-batches\/\d+$/.test(path)) body = batches.find(b => b.id === Number(path.split('/').at(-1)));
  else if (path === '/api/system/stores') body = [];
  else if (path === '/api/system/mining/config') body = { version: 0, algorithm: null, minUtilMode: null, minUtilValue: null, changedBy: null, changedAt: null };
  else if (path === '/api/utility/config') body = { config: { version: 1 }, lambdaPolicy: { version: 1 }, lambdaValid: true };
  else if (path === '/api/transactions/imports' || path === '/api/transactions') body = { content: [], page: 0, pageSize: 20, totalElements: 0 };
  else if (front = storefrontFixture(path, method)) { responseCode = front.status; body = front.body; }
  else { unexpected.push(method + ' ' + path); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  if(path==='/api/products'&&method==='POST'&&state.loseCreateResponse)return page.call('Fetch.failRequest',{requestId,errorReason:'Failed'});
  const responseHeaders = [{ name: 'Content-Type', value: 'application/json' }];
  if (path === '/api/auth/login' || path === '/api/auth/refresh') responseHeaders.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-only-csrf; Path=/; SameSite=Lax' });
  const search = url.searchParams.get('search') || '', inventoryId = /^\/api\/products\/\d+\/(batches|inventory-summary)$/.test(path) && method === 'GET' ? Number(path.split('/')[3]) : null;
  const inventoryError = inventoryId !== null && state.inventoryErrors.has(inventoryId);
  while (!closing && ((path === '/api/products' && state.heldSearches.has(search)) || (inventoryId !== null && state.heldInventory.has(inventoryId)))) await sleep(20);
  if (inventoryError) { responseCode = 503; body = { error: 'Stale inventory request failed' }; }
  if (responseCode < 300 && Array.isArray(body) && /^\/api\/products\/\d+\/batches$/.test(path)) {
    body = body.map(batch => batchView(batch, products, storeToday));
  } else if (responseCode < 300 && body?.batchCode) {
    body = batchView(body, products, storeToday);
  }
  await page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders, body: responseCode === 204 ? '' : Buffer.from(JSON.stringify(body)).toString('base64') });
  fulfilled.push({ path, query: url.search, method });
}
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i++) await sleep(100);
  assert.ok(existsSync(portFile), 'Chrome started');
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data => fixture(data).catch(error => { if (!closing && !/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Ho_Chi_Minh' });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
  await page.call('Page.navigate', { url: origin + '/login' }); await has('Sign in to your account'); await login(); await navigate('/store/inventory'); await has('Product Management'); await has('Fixture product 1');

 for(const [width,height] of [[1920,1080],[1536,864],[1440,900],[1366,768],[390,844]]){
 await page.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
 assert.ok(await page.evaluate(`(()=>{const r=document.querySelector('[aria-label="Product table"]');return r.scrollWidth<=r.clientWidth+1})()`),'Product fits '+width);await capture('product-compact-'+width);
 }
 await navigate('/store/categories');await has('Category Management');await has('Dairy');
 for(const [width,height] of [[1440,900],[1366,768],[390,844]]){
 await page.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
 assert.ok(await page.evaluate(`(()=>{const r=document.querySelector('[aria-label="Category table"]');return r.scrollWidth<=r.clientWidth+1})()`),'Category fits '+width);await capture('category-density-'+width);
 }
 await navigate('/store/batches');await has('No product selected');
 assert.equal(await page.evaluate(`!!document.querySelector('[aria-label="Inventory summary"]')`),false);
 assert.equal(await page.evaluate(`!!document.querySelector('[aria-label="Inventory batch table"]')`),false);
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Refresh batches"]').disabled`),true);
 assert.equal(await page.evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Add batch").disabled'),true);
 await capture('batch-no-product');await selectProduct(1);await has('BATCH-9');
 await page.evaluate(`document.querySelector('[aria-label="Select product"]').blur()`);
 assert.ok(await page.evaluate(`document.querySelector('[aria-label="Select product"]').value.includes("Fixture product 1")`));
 await ariaClick('Clear selected product');await has('No product selected');assert.equal(await page.evaluate(`!!document.querySelector('[aria-label="Inventory summary"]')`),false);
 await input('Select product','Fixture product');await page.evaluate('document.querySelector("[role=combobox]").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');await has('No product selected');
 state.heldInventory.add(1);await selectProduct(1);await waitFor(()=>calls.some(c=>c.path==='/api/products/1/batches'),'inventory requested');await selectProduct(2);await has('NO-EXPIRY-BATCH');state.heldInventory.delete(1);await sleep(200);
 assert.equal(await page.evaluate('document.querySelector(`[aria-label="Inventory batch table"]`).textContent.includes("BATCH-9")'),false);
 await selectProduct(1);await has('BATCH-9');await input('Search batch code','no-match');await has('No matching batches.');await selectProduct(2);await has('NO-EXPIRY-BATCH');assert.equal(await page.evaluate('document.querySelector(`[aria-label="Search batch code"]`).value'),'');
 await selectProduct(1);await has('BATCH-9');await capture('batch-selected-product');
 assert.equal(await page.evaluate(`document.querySelectorAll('[aria-label="Inventory summary"] .lucide-list-filter').length`),1);
 await page.evaluate('document.querySelectorAll(".f02-inventory-filter-card dt button")[1].click()');
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Filter batches: Sellable"]').getAttribute('aria-pressed')`),'false');
 await page.evaluate('document.querySelectorAll(".f02-inventory-filter-card dt button")[1].focus()');
 assert.ok(await page.evaluate('document.querySelectorAll(".f02-inventory-filter-card [role=tooltip]")[1].getClientRects().length>0'));
 const inventoryValues=await page.evaluate(`[...document.querySelectorAll('[aria-label="Inventory summary"] dd')].map(e=>e.textContent)`);
 await ariaClick('Filter batches: Expiring in 7 days');await has('Showing: Expiring in 7 days');
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Filter batch status"]').value`),'ACTIVE');
 assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".f02-batch-table tbody tr:not(.f02-table-empty)")].map(r=>r.children[0].textContent)'),['SOON']);
 await ariaClick('Remove quick filter');assert.equal(await page.evaluate(`document.querySelector('[aria-label="Filter batch status"]').value`),'');
 await ariaClick('Filter batches: Expired');await has('Showing: Expired');assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".f02-batch-table tbody tr:not(.f02-table-empty)")].map(r=>r.children[0].textContent)'),['EXPIRED']);
 await ariaClick('Filter batches: Blocked');assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".f02-batch-table tbody tr:not(.f02-table-empty)")].map(r=>r.children[0].textContent)'),['BLOCKED-SOON']);await ariaClick('Filter batches: Blocked');assert.equal(await page.evaluate('document.body.innerText.includes("Showing: Blocked")'),false);
 await page.evaluate(`document.querySelector('[aria-label="Filter batches: Sellable"]').focus()`);await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});await page.call('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});await has('Showing: Sellable');
 assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('[aria-label="Inventory summary"] dd')].map(e=>e.textContent)`),inventoryValues);
 await input('Filter batch status','EXPIRED','select');assert.equal(await page.evaluate('document.body.innerText.includes("Showing: Sellable")'),false);await click('Clear filters');
 await ariaClick('Filter batches: Expired');await selectProduct(2);await has('NO-EXPIRY-BATCH');assert.equal(await page.evaluate(`document.querySelector('[aria-label="Filter batch status"]').value`),'');await selectProduct(1);await has('BATCH-9');
 assert.equal(await page.evaluate(`!!document.querySelector('[aria-label="Filter batch expiry"]')`),false);
 assert.ok(await page.evaluate(`document.querySelector('[data-label="Quantity"]').textContent.includes('remaining')&&document.querySelector('[data-label="Quantity"]').textContent.includes('Initial:')`));
 await page.evaluate(`document.querySelector('[aria-label="Inventory summary"] dt button').focus()`);
 assert.ok(await page.evaluate(`document.querySelector('[aria-label="Inventory summary"] [role="tooltip"]').getClientRects().length>0`));
 await page.evaluate('document.activeElement.blur()');
 for(const [width,height] of [[1920,1080],[1536,864],[1440,900],[1366,768],[390,844]]){
 await page.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
 assert.ok(await page.evaluate(`(()=>{const r=document.querySelector('[aria-label="Inventory batch table"]');return r.scrollWidth<=r.clientWidth+1})()`),'No horizontal table overflow '+width);await capture('batch-table-responsive-'+width);
 }
 for(const [width,height] of [[1440,900],[1366,768],[390,844],[320,640]]){
 await page.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});await click('Add batch');
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Initial quantity"]').value`),'');
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Push Day"]').value`),'');
 const originalTime=await page.evaluate(`document.querySelector('[aria-label="Received time"]').value`);
 await ariaClick('Open time picker for Received time');await until('!!document.querySelector(".app-time-popup:popover-open")','Time picker open');
 assert.ok(await page.evaluate('(()=>{const r=document.querySelector(".app-time-popup").getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth})()'),'Time popup fits '+width);
 await page.evaluate(`document.querySelector('[data-part="hour"][data-number="23"]').click();document.querySelector('[data-part="minute"][data-number="59"]').click()`);await capture('batch-time-popup-'+width);await page.evaluate('document.querySelector(".app-time-popup footer button").click()');
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Received time"]').value`),originalTime);
 await ariaClick('Open time picker for Received time');await until('!!document.querySelector(".app-time-popup:popover-open")','Reopen time');
 await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'End',code:'End'});await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight'});await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home'});await click('Apply');
 assert.equal(await page.evaluate(`document.querySelector('[aria-label="Received time"]').value`),'23:00');
 await input('Received time','24:00');assert.equal(await page.evaluate(`document.querySelector('[aria-label="Received time"]').validity.valid`),false);
 await input('Received time','00:00');assert.equal(await page.evaluate(`document.querySelector('[aria-label="Received time"]').validity.valid`),true);
 await ariaClick('Open time picker for Received time');await click('Now');assert.equal(await page.evaluate('document.querySelector(".app-time-selected strong").textContent'),await page.evaluate('String(new Date().getHours()).padStart(2,"0")+":"+String(new Date().getMinutes()).padStart(2,"0")'));
 await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await until('!document.querySelector(".app-time-popup")','Escape closes time');assert.equal(await page.evaluate(`document.querySelector('[aria-label="Received time"]').value`),'00:00');
 await ariaClick('Open time picker for Received time');await page.evaluate('document.querySelector("dialog h2").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await until('!document.querySelector(".app-time-popup")','Outside closes time');
 const shape=await page.evaluate('(()=>{const d=document.querySelector("dialog"),f=d.querySelector("footer").getBoundingClientRect();return d.scrollWidth<=d.clientWidth+1&&f.bottom<=innerHeight&&f.top>0})()');assert.ok(shape);await page.evaluate('document.querySelector(".batch-content").scrollTop=100000');
 assert.ok(await page.evaluate('(()=>{const c=document.querySelector(".batch-content"),f=document.querySelector(".batch-footer").getBoundingClientRect(),last=document.querySelector(".batch-body").lastElementChild.getBoundingClientRect();return c.scrollWidth<=c.clientWidth+1&&c.getBoundingClientRect().bottom<=f.top+1&&last.bottom<=f.top+1})()'),'All content scrolls above footer '+width);
 await ariaClick('Open calendar for Expiry date');await until('!!document.querySelector(".app-calendar:popover-open")','calendar visible');
 assert.ok(await page.evaluate('(()=>{const r=document.querySelector(".app-calendar:popover-open").getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth})()'),'Calendar stays in viewport');
 await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await page.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await capture('batch-add-'+width);await click('Cancel');
 await batchAction('BATCH-9','Edit');await until('!!document.querySelector("dialog[open] .batch-primary")','edit dialog loaded');assert.equal(await page.evaluate('document.querySelector("dialog").textContent.includes("Batch ID")'),false);assert.equal(await page.evaluate('document.querySelector(".batch-primary").disabled'),true);await capture('batch-edit-'+width);await click('Cancel');
 }
 await page.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await click('Add batch');await input('Initial quantity','6');await input('Expiry date','2099-12-15');await click('Add batch');await has('Inventory batch added successfully.');assert.equal(writes().at(-1).body.pushDay,null);
 await batchAction('BATCH-9','Edit');await until('!!document.querySelector("dialog[open] .batch-primary")','edit dialog loaded');await input('Remaining quantity','8');await input('Push Day','2099-12-15');await click('Save changes');await has('Batch updated successfully.');assert.deepEqual(writes().at(-1).body,{remainingQuantity:8,pushDay:'2099-12-15'});
 await batchAction('BATCH-9','Edit');await until('!!document.querySelector("dialog[open] .batch-primary")','edit dialog loaded');assert.equal(await page.evaluate('[...document.querySelectorAll("dialog button")].some(b=>b.textContent==="Clear Expiry Date")'),false);await click('Clear Push Day');await has('Push Day cleared successfully.');assert.equal(writes().at(-1).method,'DELETE');await click('Cancel');
 await selectProduct(2);await has('NO-EXPIRY-BATCH');await click('Add batch');assert.equal(await page.evaluate(`document.querySelector('[aria-label="Expiry date"]').required`),false);await input('Initial quantity','5');await click('Add batch');await has('Inventory batch added successfully.');assert.equal(writes().at(-1).body.expiryDate,null);
 await batchAction('NO-EXPIRY-BATCH','Edit');await until('!!document.querySelector("dialog[open] .batch-primary")','edit dialog loaded');await input('Expiry date','2099-12-10');await click('Save changes');await has('Batch updated successfully.');await batchAction('NO-EXPIRY-BATCH','Edit');await until('!!document.querySelector("dialog[open] .batch-primary")','edit dialog loaded');await click('Clear Expiry Date');await click('Confirm clear expiry date');await has('Expiry date cleared successfully.');assert.equal(writes().at(-1).method,'DELETE');await click('Cancel');

 await selectProduct(1);await has('BATCH-9');
 for(const code of ['EXPIRED','BLOCKED-SOON']){await batchAction(code,'Edit');await until('!!document.querySelector("dialog .batch-primary")','edit loaded');await input('Remaining quantity','1');await click('Save changes');await has('Batch updated successfully.');}
 await batchAction('BATCH-9','Edit');await until('!!document.querySelector("dialog .batch-primary")','edit loaded');state.writeError='Stock is protected by checkout reservation.';await input('Remaining quantity','7');await click('Save changes');await has('Stock is protected by checkout reservation.');assert.ok(await page.evaluate('!!document.querySelector("dialog[open]")'));state.writeError='';await click('Cancel');
 await navigate('/store/edit-product?productId=1');await has('Product information');await productTab('Inventory Batches');await has('BATCH-9');await click('Add batch');await capture('batch-from-product-details');await click('Cancel');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);console.log(JSON.stringify({result:'PASS fixtures',checks:['add required/optional without Push Day','edit quantity/date','clear dates via DELETE','required expiry cannot clear','unchanged disabled','responsive sticky footer','expired and blocked edits','reservation error keeps modal open','modal from Product Details'],artifacts,realBackendWrites:0}));
} catch (error) {
  try { if (page) await capture('failure'); } catch {}
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, errors, unexpected, lastCalls: calls.slice(-8), artifacts }, null, 2)); process.exitCode = 1;
} finally {
  closing = true; state.hold = false;
  if (page) { try { await page.call('Browser.close'); } catch {} page.ws.close(); }
  if (chrome.exitCode === null) await Promise.race([new Promise(done=>chrome.once('exit',done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-f02-browser-')) { try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {} }
}

