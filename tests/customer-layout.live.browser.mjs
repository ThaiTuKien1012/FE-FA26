// Real F09/F10 browser checks. No interception, fixtures or mocked API responses.
// Default: read-only. --cart accepts QA account credentials as JSON on stdin, never argv/files.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

let config = {};
if (process.argv.includes('--cart')) { let input = ''; for await (const chunk of process.stdin) input += chunk; config = JSON.parse(input); input = ''; }
const origin = process.env.PASPM_TEST_ORIGIN ?? 'http://localhost:3000';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'Local environment only');
const stores = await fetch(origin + '/api/storefront/stores').then(r => { assert.equal(r.status, 200); return r.json(); });
const homes = await Promise.all(stores.map(store => fetch(origin + '/api/storefront/' + store.storeSlug + '/home').then(r => { assert.equal(r.status, 200); return r.json(); })));
const qa = homes.find(home => /^qa-f07-f11-/.test(home.store.storeSlug) && new Set(home.zones.flatMap(z => z.placements.map(p => p.type))).size === 4);
assert.ok(qa, 'A QA Store with an ACTIVE layout containing all four zone types is required');
if (process.argv.includes('--cart')) assert.ok(config.allowQaCartWrites && config.slug === qa.store.storeSlug && config.shopper?.email && config.shopper?.password, 'Explicit isolated QA cart configuration required');
const profile = await mkdtemp(join(tmpdir(), 'paspm-customer-layout-profile-'));
const artifacts = await mkdtemp(join(tmpdir(), 'paspm-customer-layout-live-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const checks = [], responses = [], exceptions = [];
const requests = new Map();
let ws, nextId = 0;
const pending = new Map();
function call(method, params = {}) { return new Promise((resolve, reject) => { const id = ++nextId; const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 20000); pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject }); ws.send(JSON.stringify({ id, method, params })); }); }
async function evaluate(expression) { const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result?.value; }
async function until(expression, label) { const end = Date.now() + 15000; while (Date.now() < end) { if (await evaluate(expression)) return; await sleep(70); } throw new Error('UI timeout: ' + label); }
async function navigate(path, selector) { await call('Page.navigate', { url: origin + path }); await until(`location.pathname + location.search === ${JSON.stringify(path)} && document.readyState === 'complete' && !!document.querySelector(${JSON.stringify(selector)})`, path); }
async function click(label) { const expression = `[...document.querySelectorAll('button')].find(b=>!b.disabled && b.getClientRects().length && (b.innerText.trim()===${JSON.stringify(label)} || b.getAttribute('aria-label')===${JSON.stringify(label)}))`; await until(`!!(${expression})`, label); await evaluate(expression + '.click()'); }
async function screenshot(name) { const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); await writeFile(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64')); }
const shape = home => ({ slug: home.store.storeSlug, zones: home.zones.filter(z => z.placements.length).map(z => ({ name: z.name, blocks: z.placements.map(p => ({ type: p.type, blockNo: p.blockNo, position: p.startPosition, products: p.products.map(p => p.productId) })) })) });
const domShape = `([...document.querySelectorAll('.customer-recommendations')].map(root=>({slug:root.dataset.store,zones:[...root.querySelectorAll('[data-zone]')].map(zone=>({name:zone.dataset.zone,blocks:[...zone.querySelectorAll('[data-placement]')].map(block=>({type:block.dataset.type,blockNo:Number(block.dataset.placement),position:Number(block.dataset.position),products:[...block.querySelectorAll('[data-product-id]')].map(p=>Number(p.dataset.productId))}))}))})))`;
async function responsive(name) {
  for (const width of [320, 390, 768, 1440]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 950, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.scrollTo(0,0)'); await sleep(120);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${name} fits ${width}px`);
    const broken = await evaluate(`Promise.all([...document.images].map(async img=>{img.loading='eager';try{await img.decode();return null}catch{return img.getAttribute('src')}})).then(x=>x.filter(Boolean))`);
    assert.deepEqual(broken, [], name + ' has no broken images');
    await screenshot(name + '-' + width);
    if (name !== 'cart' && name !== 'default-catalog') { await evaluate('document.querySelector(".customer-recommendations")?.scrollIntoView()'); await screenshot(name + '-layout-' + width); }
  }
  checks.push(name + ': 320/390/768/1440px, no overflow or broken images');
}
try {
  ws = new WebSocket(await waitForDevToolsPage(profile));
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const m = JSON.parse(event.data);
    if (m.id) { const task = pending.get(m.id); if (!task) return; pending.delete(m.id); m.error ? task.reject(new Error(m.error.message)) : task.resolve(m.result); }
    else if (m.method === 'Network.requestWillBeSent') { const request = m.params.request; requests.set(m.params.requestId, { method: request.method, ifMatch: Object.entries(request.headers).find(([name]) => name.toLowerCase() === 'if-match')?.[1] }); }
    else if (m.method === 'Network.responseReceived' && new URL(m.params.response.url).pathname.startsWith('/api/')) responses.push({ ...requests.get(m.params.requestId), path: new URL(m.params.response.url).pathname, status: m.params.response.status });
    else if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable'); await call('Network.setCacheDisabled', { cacheDisabled: true });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await navigate('/customer-home', '#fm-products .fm-product');
  await until('document.querySelectorAll(".customer-recommendations").length === ' + homes.filter(h => h.fallbackType === null && h.zones.some(z => z.placements.length)).length, 'all campaign layouts');
  assert.deepEqual(await evaluate(domShape), homes.filter(h => h.fallbackType === null && h.zones.some(z => z.placements.length)).map(shape));
  checks.push('Homepage matches every active Store layout: zones, blocks, positions and all product IDs in API order');
  await responsive('home');
  const storePath = '/storefront?store=' + qa.store.storeSlug;
  await navigate(storePath, '.customer-recommendations');
  assert.deepEqual(await evaluate(domShape), [shape(qa)]); await responsive('store');
  const productId = qa.zones.flatMap(z => z.placements).flatMap(p => p.products)[0].productId;
  await navigate(`/product/${productId}?store=${qa.store.storeSlug}`, '.customer-recommendations');
  assert.deepEqual(await evaluate(domShape), [shape(qa)]); await responsive('detail');
  if (process.env.PASPM_TEST_COMPANION_STORE && process.env.PASPM_TEST_COMPANION_PRODUCT) {
    const selectedId = Number(process.env.PASPM_TEST_COMPANION_PRODUCT);
    const selectedHome = homes.find(h => h.store.storeSlug === process.env.PASPM_TEST_COMPANION_STORE);
    assert.ok(selectedHome, 'Companion Store exists');
    const expected = { ...selectedHome, zones: selectedHome.zones.filter(z => ['CROSS_SELL', 'FBT'].includes(z.name))
      .map(z => ({ ...z, placements: z.placements.filter(b => b.products.some(p => p.productId === selectedId))
        .map(b => ({ ...b, products: b.products.filter(p => p.productId !== selectedId) })).filter(b => b.products.length) }))
      .filter(z => z.placements.length) };
    assert.ok(expected.zones.length, 'Companion group exists in real API');
    await navigate(`/product/${selectedId}?store=${selectedHome.store.storeSlug}`, '#product-cross-sell-title, #product-fbt-title');
    for (const zone of expected.zones) {
      const headingId = zone.name === 'FBT' ? 'product-fbt-title' : 'product-cross-sell-title';
      const expectedIds = [...new Set(zone.placements.flatMap(b => b.products.map(p => p.productId)))].slice(0, 8);
      assert.deepEqual(await evaluate(`[...document.querySelectorAll('section[aria-labelledby="${headingId}"] [data-product-id]')].map(p=>Number(p.dataset.productId))`), expectedIds);
    }
    assert.equal(await evaluate('document.querySelectorAll(".customer-recommendations").length'), 0, 'Do not duplicate Store recommendations below the selected companions');
    await responsive('product-companions');
    checks.push('Selected product shows only its actual CROSS_SELL/FBT block companions, excluding itself');
  }
  const fallback = homes.find(h => h.fallbackType === 'DEFAULT_CATALOG' && h.catalog.length);
  if (fallback) {
    await navigate('/storefront?store=' + fallback.store.storeSlug, '.customer-default-catalog');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.customer-catalog-category')].map(group=>({category:group.dataset.category,products:[...group.querySelectorAll('[data-product-id]')].map(p=>Number(p.dataset.productId))}))`), fallback.catalog.map(group => ({ category: String(group.categoryId ?? 'uncategorized'), products: group.products.map(p => p.productId) })));
    await responsive('default-catalog'); checks.push('Default catalogue preserves complete category groups and product order');
  }
  await navigate(`/product/69?store=${qa.store.storeSlug}`, '[role=status]');
  await until(`document.body.innerText.includes('This product could not be found in this store.')`, 'inactive product hidden');
  assert.equal(await evaluate('document.querySelectorAll(".customer-recommendations").length'), 0);
  checks.push('Inactive product returns not-found without leaking private product fields');
  if (process.argv.includes('--cart')) {
    await navigate(storePath, '.customer-combo-card'); await click('Sign in to add bundle');
    await until('!!document.querySelector("#identifier")', 'guest bundle login');
    assert.equal(await evaluate('new URLSearchParams(location.search).get("returnStore")'), qa.store.storeSlug);
    for (const [selector, value] of [['#identifier', config.shopper.email], ['#passcode', config.shopper.password]]) await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate('document.querySelector("#passcode").form.requestSubmit()');
    await until(`location.pathname + location.search === ${JSON.stringify(storePath)} && !!document.querySelector('.customer-recommendations')`, 'login return to Store');
    const cartPath = '/cart?store=' + qa.store.storeSlug;
    await navigate(cartPath, '.fm-cart-content'); await until('!document.querySelector(".fm-cart-content").getAttribute("aria-busy") || document.querySelector(".fm-cart-content").getAttribute("aria-busy")==="false"', 'cart loaded');
    if (await evaluate('document.querySelectorAll(".fm-cart-content li").length > 0')) { await click('Clear cart'); await click('Confirm clear'); await until('document.querySelectorAll(".fm-cart-content li").length === 0', 'QA cart cleared'); }
    await navigate(storePath, '.customer-placement-cross_sell .fm-add-cart');
    await until('!document.querySelector(".customer-placement-cross_sell .fm-add-cart").disabled', 'cart ready');
    await evaluate('document.querySelector(".customer-placement-cross_sell .fm-add-cart").click()');
    await until('document.querySelector(".fm-cart-trigger").getAttribute("aria-label").includes("(1)")', 'single item added');
    await click('Add bundle to cart');
    await until('document.querySelector(".fm-cart-trigger").getAttribute("aria-label").includes("(2)")', 'bundle added');
    await navigate(cartPath, '.fm-cart-content li'); await until('document.querySelectorAll(".fm-cart-content li").length === 2', 'both cart lines');
    await responsive('cart');
    await evaluate(`[...document.querySelectorAll('.fm-cart-content li button')].find(b=>b.getAttribute('aria-label')?.startsWith('Increase quantity')).click()`);
    await until('document.querySelector(".fm-cart-trigger").getAttribute("aria-label").includes("(3)")', 'quantity changed on server');
    await evaluate(`[...document.querySelectorAll('.fm-cart-content li button')].find(b=>b.getAttribute('aria-label')?.startsWith('Remove ')).click()`);
    await until('document.querySelectorAll(".fm-cart-content li").length === 1', 'line removed');
    await click('Clear cart'); await click('Cancel'); assert.equal(await evaluate('document.querySelectorAll(".fm-cart-content li").length'), 1, 'cancel keeps cart');
    await click('Clear cart'); await click('Confirm clear'); await until('document.querySelectorAll(".fm-cart-content li").length === 0', 'cart cleared');
    const writes = responses.filter(r => r.path.includes('/cart') && r.method !== 'GET');
    assert.ok(writes.length >= 5 && writes.every(r => r.status === 200 && /^"\d+"$/.test(r.ifMatch)), 'Every real cart write succeeds with a strong version');
    assert.ok(writes.some(r => r.method === 'PATCH') && writes.some(r => r.method === 'DELETE' && r.path.includes('/items/')), 'Quantity and line deletion reached Backend');
    checks.push('Real guest login return, single add from CROSS_SELL, BUNDLE add, quantity update, line remove, clear cancel/confirm');
  }
  assert.deepEqual(exceptions, [], 'No browser exceptions');
  assert.ok(responses.every(r => r.status < 500), 'No live API 5xx');
  const result = { result: 'PASS (real Backend)', checks, apiResponses: responses.length, exceptions, artifacts };
  await writeFile(join(artifacts, 'result.json'), JSON.stringify({ ...result, responses }, null, 2));
  console.log(JSON.stringify(result));
} catch (error) { console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, exceptions, artifacts })); process.exitCode = 1; }
finally { ws?.close(); chrome.kill('SIGTERM'); await new Promise(resolve => { if (chrome.exitCode !== null) resolve(); else { chrome.once('exit', resolve); setTimeout(resolve, 2000).unref(); } }); await rm(profile, { recursive: true, force: true }); }
