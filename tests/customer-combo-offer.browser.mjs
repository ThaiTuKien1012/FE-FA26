// Run with Vite serving locally: PASPM_TEST_ORIGIN=http://127.0.0.1:<port> CUSTOMER_TEST_CHROME=<chrome> node --import tsx tests/customer-combo-offer.browser.mjs
// The combo page around the end of an offer: the browser clock 10 minutes fast, 10 minutes slow and correct, a combo without an
// offer next to one whose offer ends, a refresh that fails, and how often the page reads the home in 60 seconds.
// All API traffic is answered here with fictional data. Every case has its own tab; they run side by side.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitForDevToolsPage } from './browser-devtools.mjs';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const profile = mkdtempSync(join(tmpdir(), 'paspm-combo-offer-'));
const chrome = spawn(process.env.CUSTOMER_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const MINUTE = 60_000, ENDS = 12_000, WATCH = 64_000;

const store = { storeSlug: 'demo-shop', name: 'Demo Shop', industry: 'FOOD_BEVERAGE', iconUrl: null, bannerUrl: null };
const product = id => ({ productId: id, name: 'Demo item ' + id, description: null, imageUrl: null, unit: 'box', sellingPrice: 20_000, promotion: null,
  category: { categoryId: 1, name: 'Demo' }, availability: 'AVAILABLE' });
const combo = (blockNo, ids, promotion = null) => ({ type: 'BUNDLE', blockNo, startPosition: 1, bundleKey: 'combo-' + blockNo,
  interactionKey: 'key-' + blockNo, products: ids.map(product), promotion });
/** Combo 1 has an offer until `endsAt`, combo 2 has none. */
const home = (endsAt, active) => ({ store, campaignName: 'Demo', fallbackType: null, personalisation: false, catalog: [], highlights: [], zones: [{ name: 'BUNDLE', placements: [
  combo(1, [1, 2], active ? { referencePrice: 40_000, discountAmount: 4_000, promotionalPrice: 36_000,
    startsAt: new Date(endsAt - 60 * MINUTE).toISOString(), endsAt: new Date(endsAt).toISOString() } : null),
  combo(2, [3, 4]),
] }] });

const cases = [
  ...[['correct clock', 0], ['clock 10 minutes fast', 10 * MINUTE], ['clock 10 minutes slow', -10 * MINUTE]].flatMap(([name, skew]) => [
    { name: name + ', combo with the offer', skew, page: 1, reads: [2, 2], newPrice: ENDS + 4_000 },
    { name: name + ', combo without an offer', skew, page: 2, reads: [2, 2], newPrice: ENDS + 4_000 },
  ]),
  { name: 'fast clock and no server time', skew: 10 * MINUTE, page: 1, date: false, reads: [2, 3], newPrice: 34_000 },
  { name: 'the answer never changes', skew: 0, page: 1, stuck: true, reads: [2, 3] },
  { name: 'no offer at all', skew: 10 * MINUTE, page: 1, offer: false, reads: [1, 1] },
  { name: 'the refresh fails', skew: 0, page: 1, fails: true, reads: [2, 4] },
];

async function connect(url) {
  const ws = new WebSocket(url), waiting = new Map(), handlers = [];
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.method) { handlers.forEach(handle => handle(data)); return; }
    const entry = waiting.get(data.id); waiting.delete(data.id); if (!entry) return;
    clearTimeout(entry.timer);
    data.error ? entry.reject(new Error(data.error.message)) : entry.resolve(data.result);
  });
  let id = 0;
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const key = ++id, timer = setTimeout(() => { waiting.delete(key); reject(new Error('CDP timeout: ' + method)); }, 20_000);
    waiting.set(key, { resolve, reject, timer });
    ws.send(JSON.stringify({ id: key, method, params }));
  });
  const evaluate = async expression => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  return { call, evaluate, on: handle => handlers.push(handle), close: () => ws.close() };
}

async function run(test, tab) {
  const errors = [], reads = [], broken = { on: false };
  let first, ends;
  const answer = path => {
    if (path === '/api/auth/refresh') return [401, {}];
    if (path === '/api/storefront/stores') return [200, [store]];
    if (path === '/api/storefront/demo-shop/home') {
      reads.push(Date.now());
      if (!first) { first = Date.now(); ends = first + ENDS; }
      if (test.fails && Date.now() >= ends && !broken.fixed) { broken.on = true; return [503, {}]; }
      return [200, home(ends, test.offer !== false && (test.stuck || Date.now() < ends))];
    }
  };
  tab.on(({ method, params }) => {
    if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method !== 'Fetch.requestPaused') return;
    const url = new URL(params.request.url), { requestId } = params;
    const reply = url.origin === origin && url.pathname.startsWith('/api/') ? answer(url.pathname) : null;
    if (reply === undefined) errors.push('Unexpected request ' + url.pathname);
    const [status, body] = reply ?? [404, {}];
    void (url.origin !== origin ? tab.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
      : reply === null ? tab.call('Fetch.continueRequest', { requestId })
      : tab.call('Fetch.fulfillRequest', { requestId, responseCode: status, body: Buffer.from(JSON.stringify(body)).toString('base64'), responseHeaders: [
        { name: 'Content-Type', value: 'application/json' }, ...test.date === false ? [] : [{ name: 'Date', value: new Date().toUTCString() }]] })).catch(() => {});
  });
  await tab.call('Runtime.enable');
  await tab.call('Page.enable');
  await tab.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  // `gone` counts every moment in which a combo that was on screen is not there.
  await tab.call('Page.addScriptToEvaluateOnNewDocument', { source: `{
    const Real = Date, now = () => Real.now() + (${test.skew});
    globalThis.Date = class extends Real { constructor(...args) { args.length ? super(...args) : super(now()); } static now() { return now(); } };
    globalThis.gone = 0;
    let seen = false;
    new MutationObserver(() => {
      const shown = Boolean(document.querySelector('.customer-combo-info'));
      if (seen && !shown) globalThis.gone++;
      seen ||= shown;
    }).observe(document, { childList: true, subtree: true });
  }` });
  await tab.call('Page.navigate', { url: `${origin}/storefront?store=demo-shop&bundle=${test.page}` });
  const until = async (expression, limit, label) => {
    for (const end = Date.now() + limit; Date.now() < end; await sleep(100)) if (await tab.evaluate(`Boolean(${expression})`).catch(() => false)) return;
    throw new Error(`${label}. Reads: ${reads.length}. Page: ${await tab.evaluate('document.querySelector("main")?.innerText.slice(0, 200)')}`);
  };
  const offer = `document.body.innerText.replace(/\\D/g, '').includes('36000')`;
  for (let end = Date.now() + 40_000; !first && Date.now() < end;) await sleep(50);
  await until(`document.querySelector('.customer-combo-info')`, 5_000, 'The combo is shown once the home was read');
  if (test.offer !== false) assert(await tab.evaluate(offer), 'the offer price is shown first');
  if (test.newPrice) {
    await until('!' + offer, first + test.newPrice - Date.now(), 'The new price is shown after the offer ended');
    assert(Date.now() >= ends, 'not before the server ended the offer');
  }
  const message = 'We could not update this combo';
  if (test.fails) {
    await until(`document.body.innerText.includes(${JSON.stringify(message)})`, first + ENDS + 4_000 - Date.now(), 'A failed refresh is told');
    assert(await tab.evaluate(`Boolean(document.querySelector('.customer-combo-info')) && ${offer}`), 'and the combo stays');
    broken.fixed = true;
    await tab.evaluate(`[...document.querySelectorAll('main button')].find(button => button.textContent === 'Try again').click()`);
    await until(`!${offer} && !document.body.innerText.includes(${JSON.stringify(message)})`, 4_000, 'Try again shows the new price');
  }
  await sleep(first + WATCH - Date.now());
  const inMinute = reads.filter(time => time <= first + MINUTE + 3_000).length;
  assert(inMinute >= test.reads[0] && inMinute <= test.reads[1], `${inMinute} home reads in 60 seconds, expected ${test.reads.join(' to ')}`);
  assert.equal(await tab.evaluate('globalThis.gone'), 0, 'the combo never leaves the screen');
  assert.deepEqual(errors, []);
  return inMinute;
}

const failed = [];
try {
  const { port } = new URL(await waitForDevToolsPage(profile));
  await Promise.all(cases.map(async test => {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const tab = await connect(target.webSocketDebuggerUrl);
    try { console.log('ok   ' + test.name + ', home reads in 60 seconds: ' + await run(test, tab)); }
    catch (error) { failed.push(test.name); console.log('FAIL ' + test.name + ': ' + String(error.message).slice(0, 400)); }
    finally { tab.close(); }
  }));
  assert.deepEqual(failed, []);
  console.log('customer-combo-offer: all cases passed');
} finally {
  const exited = new Promise(resolve => chrome.once('exit', resolve));
  chrome.kill();
  await exited;
  rmSync(profile, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 });
}
