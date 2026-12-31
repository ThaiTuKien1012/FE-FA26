// Fixture-only browser tests. ALL /api traffic is intercepted, including unknown endpoints.
// Start Vite on port 3011, then node tests/f11.browser.mjs (optional PASPM_TEST_ORIGIN / SESSION_TEST_CHROME).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

const analyticsState = { heldCampaignId: undefined, analyticsStatus: 200 };
const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3011';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-session-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-session-preview-'));
const chrome = spawn(process.env.SESSION_TEST_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
class CDP {
  id = 0; pending = new Map(); listeners = new Map(); closed = false;
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', event => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const pending = this.pending.get(data.id); if (!pending) return;
        this.pending.delete(data.id); data.error ? pending.reject(new Error(data.error.message)) : pending.resolve(data.result);
      } else for (const listener of this.listeners.get(data.method) || []) void listener(data.params);
    });
    ws.addEventListener('close', () => {
      this.closed = true;
      this.pending.forEach(pending => pending.reject(new Error('Browser connection closed')));
      this.pending.clear();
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
  on(name, listener) { this.listeners.set(name, [...this.listeners.get(name) || [], listener]); }
  async evaluate(expression) {
    const result = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).catch(error => { throw new Error(error.message + ' while evaluating: ' + expression.slice(0, 180)); });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }
}
const calls = [], unexpected = [], errors = [], checks = [], pages = [];
let port, browser, first, closing = false;
let activeCampaign = false;
let overviewFixtureId = 43;
let unavailableRevenue = false;
let scenario = 'rollback';
const week = [3400000, 4750000, 4100000, 6850000, 5300000, 7900000, 7100000]
  .map((revenue, i) => ({ date: '2026-11-' + (19+i), revenue }));

const longDays = Array.from({length:64}, (_,i)=>({
  date:new Date(Date.UTC(2025,11,1+i)).toISOString().slice(0,10),
  revenue: (8 + (i*7 % 13) + Math.floor(i/8)) * 500000000,
}));
const largeTotal = 932000000000;
const baseline = longDays.reduce((sum,p)=>sum+p.revenue,0);
longDays.forEach(p=>{p.revenue=Math.round(p.revenue/baseline*largeTotal);});
longDays[63].revenue += largeTotal - longDays.reduce((sum,p)=>sum+p.revenue,0);
let happyInventory = false;
const groceries = ['Sữa tươi ít đường nguyên chất thanh trùng hộp gia đình', 'Bánh mì sandwich', 'Sữa chua nha đam', 'Nước ép cam'];
const priorityItems = [0, 0, 1, 2, 3].map((product, i) => ({
  batchId: 210+i, productId: 110+product, pushDay: '2026-11-'+(21+i), expiryDate: '2026-12-0'+(i+1),
  remainingQuantity: [35, 21, 18, 12, 67][i], daysToPush: i-4,
}));
let inventoryError = false;
let zeroInventory = false;
let layoutStatus = 200;
let missingCampaign, failedReport, holdHistoricalReport = false;
let holdSevenDays = false, bundleCampaignMissing = false;
let missingUtilitySnapshot;
let donutScenario = 'mixed';
const state = { noTransactions: false, holdDashboard: false, empty: false, additionNetwork: false, inactive: false, snapshotStatus: 200, additionStatus: 200, reportStatus: 200, serial: 0, csrf: '', refresh: '', refreshStatus: 200, network: false, holdRefresh: false, holdLogout: false, logoutStatus: 200, ttl: 3600, role: 'MERCHANDISER' };
function user() { return { userId: state.role === 'STORE_ADMIN' ? 13 : 12, email: 'fixture@example.invalid', name: 'Session Fixture', roleCode: state.role, storeId: state.role === 'STORE_ADMIN' ? 2 : 1, status: 'ACTIVE', emailVerified: true, avatarUrl: null }; }
// Import the exact URL used by the app: Vite can append an HMR timestamp.
// Importing the bare path after an edit could instantiate a second, unrelated service.
const session = "(await (window.fixtureService ??= import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name))).authService";
async function until(page, expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(50); }
  throw new Error('UI timeout: ' + label);
}
const has = (page, text) => until(page, `document.body?.innerText.includes(${JSON.stringify(text)})`, text);
async function click(page, text) {
  const query = `[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&!b.disabled&&b.innerText.trim()===${JSON.stringify(text)})`;
  await until(page, `Boolean(${query})`, 'click ' + text); await page.evaluate(query + '.click()');
}
async function input(page, selector, value) {
  await page.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
}
async function capture(page, name) {
  if (!artifacts) return;
  const shot = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64'));
}
async function fixture(page, { requestId, request }) {
  const url = new URL(request.url);
  // Background video decoding is unrelated to session UI and can exhaust a
  // headless renderer after repeated Login mounts. Keep these fixtures deterministic.
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) {
    return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  }
  const path = url.pathname, method = request.method;
  calls.push({ path, method, search: url.search });
  while(state.holdDashboard&&(path.startsWith('/api/dashboard/')||path.startsWith('/api/campaign')))await sleep(20);
  let code = 200, body, headers = [{ name: 'Content-Type', value: 'application/json' }];
  const header = name => Object.entries(request.headers).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  try {
    if (state.network) return page.call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 };
    else if (['/api/auth/login', '/api/auth/google', '/api/auth/refresh'].includes(path)) {
      if (path.endsWith('/refresh')) {
        while (state.holdRefresh) await sleep(20);
        assert.equal(header('X-CSRF-Token'), state.csrf, 'CSRF must match the latest rotation');
        if (state.refreshStatus !== 200) { code = state.refreshStatus; body = { error: 'Controlled session failure' }; }
      }
      if (code === 200) {
        state.serial++; state.csrf = 'fixture-csrf-' + state.serial; state.refresh = 'fixture-refresh-' + state.serial;
        body = { accessToken: 'fixture-access-' + state.serial, expiresIn: state.ttl, tokenType: 'Bearer', csrfToken: state.csrf };
        headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=' + state.csrf + '; Path=/; SameSite=Strict' }, { name: 'Set-Cookie', value: 'PASPM-REFRESH=' + state.refresh + '; HttpOnly; Path=/; SameSite=Strict' });
      }
    } else if (path === '/api/auth/me') {
      assert.match(header('Authorization') || '', /^Bearer fixture-access-/); body = user();
    } else if (path === '/api/auth/logout' || path === '/api/auth/logout-all') {
      while (state.holdLogout) await sleep(20);
      assert.match(header('Authorization') || '', /^Bearer fixture-access-/);
      assert.equal(header('X-CSRF-Token'), state.csrf); code = state.logoutStatus;
      body = { message: 'Logged out' };
      if (code === 200) headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=; Max-Age=0; Path=/' }, { name: 'Set-Cookie', value: 'PASPM-REFRESH=; Max-Age=0; HttpOnly; Path=/' });
    } else if (path === '/api/utility/config') {
      body = { config: { alpha: 0.6, beta: 0.4, lambda: 0.1, salesWindowDays: 30, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaPolicy: { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaValid: true };
    } else if (path === '/api/products') body = url.searchParams.get('pageSize') === '100' ? {content:[{id:13,name:'Fixture due product'}],totalPages:1} : { content: [], page: 0, pageSize: Number(url.searchParams.get('pageSize') || 20), totalElements: 0, totalPages: 0 };
    else if (path === '/api/utility/expiry-push-batches' && inventoryError) { code = 500; body = { error: 'Inventory unavailable' }; }
    else if (path === '/api/utility/expiry-push-batches' && zeroInventory) body = {page:0,pageSize:5,totalElements:0,asOfDate:'2026-02-30',timeZone:'Asia/Ho_Chi_Minh',warnings:[],items:[]};
    else if (happyInventory && path === '/api/utility/expiry-push-batches') body = {page:0,pageSize:5,totalElements:12,asOfDate:'2026-11-25',timeZone:'Asia/Ho_Chi_Minh',warnings:[],items:priorityItems};
    else if (path === '/api/utility/expiry-push-batches') body = {page:0,pageSize:5,totalElements:7,asOfDate:'2026-11-25',timeZone:'Asia/Ho_Chi_Minh',warnings:[],items:[{productId:13,batchId:77,pushDay:'2026-11-24',expiryDate:null,daysToPush:-1,remainingQuantity:5},{productId:999,batchId:78,pushDay:'2026-11-23',expiryDate:'2026-12-01',remainingQuantity:19}]};
    else if (/^\/api\/products\/11[0-3]$/.test(path)) {
      const id = Number(path.split('/').pop());
      body = { id, name: groceries[id-110] };
    }
    else if (path === '/api/products/13') body = { id: 13, name: 'Fixture due product' };
    else if (path === '/api/products/999') { code = 404; body = { error: 'Product unavailable' }; }
    else if (path === '/api/storefront/active-layout' && layoutStatus !== 200) { code = layoutStatus; body = { error: 'Layout unavailable' }; }
    else if (path === '/api/storefront/active-layout') body = activeCampaign
      ? activeScenario().activeLayout
      : { defaultLayout: true, campaign: null, layout: null };
    else if (path === '/api/storefront/stores') body = [];
    else if (path === '/api/store/profile') body = { storeId: 1, name: 'Fixture Store', slug: 'fixture-store', status: 'ACTIVE', version: 1 };
    else if (path === '/api/categories') body = [];
    else if (path === '/api/system/mining/config') body = { version: 0, algorithm: null, minUtilMode: null, minUtilValue: null, changedBy: null, changedAt: null };
    else if (path === '/api/system/utility/lambda-policy') body = { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' };
    else if (path === '/api/system/mining/stores') body = { items: [], page: 0, pageSize: 20, totalElements: 0 };
    else if (path === '/api/dashboard/snapshot-utilities') {
      const id = Number(url.searchParams.get('snapshotId')) || undefined;
      const pageNumber = Number(url.searchParams.get('page') || 0);
      const pageSize = Number(url.searchParams.get('pageSize') || 20);
      code = id !== undefined && (id === missingUtilitySnapshot || !utilityFixtures.some(item => item.snapshotId === id)) ? 404 : state.snapshotStatus;
      const items = state.empty ? [] : id !== undefined ? utilityFixtures.filter(item => item.snapshotId === id)
        : pageNumber ? utilityFixtures.slice(2) : utilityFixtures.slice(0, Math.min(2, pageSize));
      body = code === 200 ? { items, page: pageNumber, pageSize, totalElements: state.empty ? 0 : id ? 1 : 21 }
        : { error: 'Fixture failure', ...(state.inactive ? { code: 'STORE_INACTIVE' } : {}) };
    }
    else if (path === '/api/dashboard/bundle-additions') {
      while (state.holdBundles && !closing) await sleep(20);
      if (state.additionNetwork) return page.call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
      const defaults = !url.search;
      const from = defaults ? '2026-10-27' : url.searchParams.get('from');
      const to = defaults ? '2026-11-25' : url.searchParams.get('to');
      assert.ok(from && to, 'Filtered Bundle Activity supplies both dates');
      const campaignId = Number(url.searchParams.get('campaignId')) || null;
      const start = Date.parse(from + 'T00:00:00Z'), count = 1 + (Date.parse(to + 'T00:00:00Z') - start) / 86400000;
      assert.ok(count >= 1 && count <= 90, 'Pushed only valid inclusive date windows');
      while (count === 7 && holdSevenDays) await sleep(20);
      code = campaignId && bundleCampaignMissing ? 404 : state.additionStatus;
      const days = Array.from({ length: count }, (_, index) => {
        if (defaults && donutScenario !== 'legacy') {
          const last = index === count - 1;
          const MINED = last && donutScenario === 'large' ? 1 : last && ['mixed','mined'].includes(donutScenario) ? 156 : 0;
          const MANUAL = last && donutScenario === 'large' ? 8000000000000000 : last && ['mixed','manual'].includes(donutScenario) ? 84 : 0;
          return { date:new Date(start + index*86400000).toISOString().slice(0,10), addActionsByOrigin:{MINED, MANUAL},
            addedProductUnits: last && donutScenario === 'mixed' ? (user().storeId === 2 ? 721 : 652) : MINED + MANUAL };
        }
        const offset = count - 1 - index;
        const recent = count > 1 && offset < 7;
        const MINED = recent ? [3, 5, 2, 4, 0, 2, 1][offset] : 0;
        const MANUAL = recent ? [2, 2, 2, 1, 0, 3, 0][offset] : 0;
        return { date: new Date(start + index * 86400000).toISOString().slice(0, 10), addActionsByOrigin: { MINED, MANUAL }, addedProductUnits: MINED * 3 + MANUAL * 2 };
      });
      const total = field => days.reduce((sum, day) => sum + field(day), 0);
      body = code === 200 ? {
        from, to, campaignId, timeZone: 'Asia/Ho_Chi_Minh', days,
        totalAddActions: total(day => day.addActionsByOrigin.MINED + day.addActionsByOrigin.MANUAL),
        totalAddedProductUnits: total(day => day.addedProductUnits),
        addActionsByOrigin: { MINED: total(day => day.addActionsByOrigin.MINED), MANUAL: total(day => day.addActionsByOrigin.MANUAL) },
      } : { error: 'Fixture filter failure' };
      if (defaults && donutScenario === 'inconsistent') body.totalAddActions = 1;
    }
    else if (/^\/api\/dashboard\/campaigns\/(42|43|44|45)\/analytics$/.test(path)) {
      assert.equal(method, 'GET');
      assert.equal(url.search, '');
      assert.match(header('Authorization') || '', /^Bearer fixture-access-/);
      const campaignId = Number(path.split('/')[4]);
      while (analyticsState.heldCampaignId === campaignId && !closing) await sleep(20);
      code = campaignId === missingCampaign ? 404 : analyticsState.analyticsStatus;
      const current = activeCampaign && campaignId === overviewFixtureId;
      body = code !== 200 ? { error: 'Fixture analytics request failed' } : current ? activeScenario().analytics : {
        42: analyticsFixture,
        45: { ...emptyAnalytics, campaignId, name: 'Published fixture campaign', status: 'PUBLISHED' },
        44: {
          ...emptyAnalytics, campaignId, name: 'Draft fixture campaign', status: 'DRAFT', intervals: [], dailyRevenue: [],
          interactionBreakdown: [], historyCoverage: 'UNAVAILABLE', revenueCoverage: 'UNAVAILABLE', interactionCoverage: 'UNAVAILABLE',
          storeRevenue: null, completedPaidOrders: null, totalClicks: null, totalAddToCartClicks: null,
        },
      }[campaignId];
    }
    else if (path === '/api/campaigns') {
      const items = campaignList().filter(item => item.campaignId !== missingCampaign);
      body = { items, page: 0, pageSize: 100, totalElements: items.length };
    }
    else if (/^\/api\/campaigns\/\d+$/.test(path)) {
      const id = Number(path.split('/').at(-1));
      const item = campaignList().find(entry => entry.campaignId === id);
      code = !item || id === missingCampaign ? 404 : 200;
      body = code === 200 ? item : { error: 'Campaign not found' };
    }
    else if (path === '/api/campaigns/43/reports') body = { items: [], page: 0, pageSize: 100, totalElements: 0 };
    else if (path === '/api/campaigns/42/reports') {
      const items = state.reportStatus === 404 ? savedReports.filter(report => report.reportId !== 72) : savedReports;
      body = { items, page: 0, pageSize: 100, totalElements: items.length };
    }
    else if (path.startsWith('/api/campaign-reports/')) {
      const id = Number(path.split('/').at(-1));
      while (id === 71 && holdHistoricalReport) await sleep(20);
      code = id === failedReport ? 500 : id === 72 ? state.reportStatus : 200;
      body = code === 200 ? savedReports.find(report => report.reportId === id) : { error: 'Report unavailable' };
    }
    else if (path === '/api/transactions') body = { content: state.noTransactions ? [] : [{ transactionId: 1 }], page: 0, pageSize: 1, totalElements: state.noTransactions ? 0 : 5 };
    else { unexpected.push(path); code = 599; body = { error: 'Unconfigured fixture endpoint' }; }
  } catch (error) { errors.push(error.message); code = 599; body = { error: 'Fixture assertion failed' }; }
  await page.call('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: headers, body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl); await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); }); return new CDP(ws);
}
async function newPage(targetId) {
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const page = await connect(targets.find(target => target.id === targetId || !targetId && target.type === 'page').webSocketDebuggerUrl); pages.push(page);
  page.on('Fetch.requestPaused', request => fixture(page, request).catch(error => {
    // Navigation can cancel an intercepted resource before CDP fulfills/fails it.
    // Unknown API routes and assertion errors are recorded separately by fixture().
    if (!closing && !page.closed && error.message !== 'Invalid InterceptionId.') errors.push(error.message);
  }));
  page.on('Runtime.exceptionThrown', event => errors.push(event.exceptionDetails.exception?.description || event.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  // Vite dev serves every module as a resource; the default 250-entry Resource Timing buffer fills before the
  // snapshot request this test looks for (KI-02 in docs/BROWSER_TESTS.md), so make it large enough.
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `performance.setResourceTimingBufferSize(5000);window.fixtureDocumentId=crypto.randomUUID();window.fixtureOffset=0;const originalNow=Date.now;Date.now=()=>originalNow()+window.fixtureOffset;
    window.google={accounts:{id:{initialize:({callback})=>{window.googleCallback=callback},prompt:()=>window.googleCallback({credential:'fixture-google-only'})}}};` });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  return page;
}
async function navigate(page, path) { await page.call('Page.navigate', { url: origin + path }); }
async function reload(page) {
  const previous = await page.evaluate('window.fixtureDocumentId');
  await page.call('Page.reload');
  await until(page, `window.fixtureDocumentId&&window.fixtureDocumentId!==${JSON.stringify(previous)}&&performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')`, 'new document loaded');
}
async function authenticated(page) {
  if (process.argv.includes('--production')) { await until(page, "location.pathname === '/store/profile' && !!document.querySelector('main')", 'Store profile after login'); return; }
  await until(page, "performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')", 'session module loaded');
  await until(page, `(async()=>${session}.getSnapshot().status==='authenticated')()`, 'authenticated');
}
async function emailLogin(page) {
  await has(page, 'Sign in to your account');
  await input(page, 'input[type=email]', 'fixture@example.invalid'); await input(page, 'input[type=password]', 'FixturePassword12');
  await page.evaluate("document.querySelector('input[type=password]').form.requestSubmit()");
  await authenticated(page);
}

const analyticsFixture = {
  campaignId: 42, name: 'Ended fixture campaign', status: 'ENDED', selectedLayoutId: 92, timeZone: 'Asia/Ho_Chi_Minh',
  intervals: [
    { startAt: '2026-11-22T17:00:00Z', endAt: '2026-11-23T12:00:00Z', layoutId: 91 },
    { startAt: '2026-11-24T17:00:00Z', endAt: '2026-11-25T14:00:00Z', layoutId: 92 },
  ],
  historyCoverage: 'COMPLETE', revenueCoverage: 'COMPLETE', interactionCoverage: 'PARTIAL',
  storeRevenue: 245000, completedPaidOrders: 2, totalClicks: 8, totalAddToCartClicks: 0,
  dailyRevenue: [{ date: '2026-11-23', revenue: 150000 }, { date: '2026-11-25', revenue: 95000 }],
  interactionBreakdown: [
    { blockType: 'BANNER', clicks: 3, addToCartClicks: 0 }, { blockType: 'BUNDLE', clicks: 3, addToCartClicks: 0 },
    { blockType: 'CROSS_SELL', clicks: 1, addToCartClicks: 0 }, { blockType: 'FBT', clicks: 1, addToCartClicks: 0 },
  ],
};

const utilityFixtures = [
  { snapshotId: 18, rangeStart: '2026-10-01', rangeEnd: '2026-10-04', analysisDate: '2026-10-05', createdAt: '2026-11-25T05:00:00Z', totalWeightedUtility: 219.430001 },
  { snapshotId: 16, rangeStart: '2026-09-01', rangeEnd: '2026-09-20', analysisDate: '2026-09-21', createdAt: '2026-11-24T05:00:00Z', totalWeightedUtility: 48.125 },
  { snapshotId: 17, rangeStart: '2026-08-01', rangeEnd: '2026-08-09', analysisDate: '2026-08-10', createdAt: '2026-11-22T18:15:00Z', totalWeightedUtility: 0 },
];
const emptyAnalytics = {
  ...analyticsFixture, selectedLayoutId: null, intervals: [], dailyRevenue: [], interactionCoverage: 'COMPLETE',
  storeRevenue: 0, completedPaidOrders: 0, totalClicks: 0, totalAddToCartClicks: 0,
  interactionBreakdown: analyticsFixture.interactionBreakdown.map(row => ({ ...row, clicks: 0 })),
};

function activeScenario() {
  const campaignId = overviewFixtureId;
  const kind = campaignId === 43 ? 'zero' : scenario;
  const activatedAt = {
    weekly: '2026-11-18T17:00:00Z', single: '2026-11-22T17:00:00Z', large: '2025-11-30T17:00:00Z',
    zero: '2026-11-25T03:30:00Z', rollback: analyticsFixture.intervals[1].startAt,
  }[kind];
  const role = kind === 'single' ? 'A' : 'B';
  const layoutAId = 91, layoutBId = 92;
  const selectedLayoutId = role === 'A' ? layoutAId : layoutBId;
  const name = kind === 'single' ? 'Weekend essentials and seasonal favourites for the whole family' : 'Weekend essentials';
  const identity = { campaignId, name, status: 'ACTIVE', selectedLayoutId };
  const campaign = { ...identity, activatedAt, layoutAId, layoutBId };
  const layout = { campaignId, role, layoutId: selectedLayoutId };
  const intervals = kind === 'rollback' ? [analyticsFixture.intervals[0]] : [];
  intervals.push({ startAt: activatedAt, endAt: null, layoutId: selectedLayoutId });
  const analytics = { ...(kind === 'zero' ? emptyAnalytics : analyticsFixture), ...identity, intervals };
  if (kind === 'single') analytics.dailyRevenue = [{ date: '2026-11-23', revenue: 245000 }];
  if (kind === 'large' || kind === 'weekly') {
    analytics.dailyRevenue = kind === 'large' ? longDays : week;
    analytics.storeRevenue = analytics.dailyRevenue.reduce((sum, row) => sum + row.revenue, 0);
    analytics.interactionCoverage = 'COMPLETE';
    if (kind === 'weekly') analytics.completedPaidOrders = 146;
  }
  if (kind === 'large' || kind === 'weekly' || analyticsState.interactions === 'PARTIAL') {
    analytics.totalAddToCartClicks = 3;
    analytics.interactionBreakdown = analytics.interactionBreakdown.map(row =>
      row.blockType === 'BUNDLE' ? { ...row, addToCartClicks: 3 } : row);
  }
  if (analyticsState.interactions === 'UNAVAILABLE') Object.assign(analytics, {
    interactionCoverage: 'UNAVAILABLE', totalAddToCartClicks: null, totalClicks: null, interactionBreakdown: [],
  });
  if (unavailableRevenue) Object.assign(analytics, {
    storeRevenue: null, completedPaidOrders: null, revenueCoverage: 'UNAVAILABLE', dailyRevenue: [],
  });
  return { activeLayout: { defaultLayout: false, campaign, layout }, analytics };
}

function campaignList() {
  if (!activeCampaign) return campaignFixtures;
  const { campaign } = activeScenario().activeLayout;
  return [...campaignFixtures.filter(item => item.campaignId !== campaign.campaignId), campaign];
}
const campaignFixtures = [
  { campaignId: 42, name: 'Ended fixture campaign', status: 'ENDED', activatedAt: analyticsFixture.intervals[1].startAt, endedAt: analyticsFixture.intervals[1].endAt, selectedLayoutId: 92, layoutAId: 91, layoutBId: 92 },
  { campaignId: 44, name: 'Draft fixture campaign', status: 'DRAFT' },
  { campaignId: 45, name: 'Published fixture campaign', status: 'PUBLISHED' },
];
const reportFixture = { reportId: 72, campaignId: 42, snapshotId: 18, createdAt: '2026-11-25T11:00:00Z', evaluationCount: 12, simulated: true, algorithmVersion: 'OFFLINE_REPLAY_V4', rangeStart: '2026-11-01', rangeEnd: '2026-11-25', datasetHash: 'fixture-only', assumptions: { nExceedsBaseline: true, baselineProductsCompared: 2, comparedProductCountN: 3 }, layouts: ['A','B'].map((role,index) => ({ layoutId: 91+index, layoutVersion: 1+index, role, hitRate: { numerator: 0, denominator: 12, rate: 0 }, bundleConversion: { numerator: 0, denominator: 0, rate: null }, capturedUtility: { numerator: 30, denominator: 120, rate: 0.25 }, priorityCoverage: index ? null : 0, priorityCoverageDenominator: index ? null : 2 })) };
const savedReports = [
  reportFixture,
  { ...reportFixture, reportId: 71, createdAt: '2026-11-24T11:00:00Z', algorithmVersion: 'OFFLINE_REPLAY_V1', evaluationCount: 8, assumptions: {} },
  { ...reportFixture, reportId: 73, evaluationCount: 15 },
];

async function select(page, label, value, scope = 'document') {
  await page.evaluate(`(()=>{const e=[...${scope}.querySelectorAll('label')].find(e=>e.textContent.startsWith(${JSON.stringify(label)})).querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}
try {
  const end = Date.now() + 15000;
  while (!existsSync(join(profile, 'DevToolsActivePort')) && Date.now() < end) await sleep(100);
  assert.ok(existsSync(join(profile, 'DevToolsActivePort')), 'Chrome started');
  const [portText, browserPath] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/); port = Number(portText);
  browser = await connect('ws://127.0.0.1:' + port + browserPath); first = await newPage();
  await navigate(first, '/login'); await emailLogin(first);
  await until(first, "location.pathname === '/store/profile' && !!document.querySelector('main')", 'Store profile after login');
  await first.evaluate("history.pushState({},'', '/store/dashboard');window.dispatchEvent(new Event('popstate'))");
  await has(first, 'No active campaign.'); await has(first, '24-11-2026');
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-tabs [role=tab]')].map(tab => tab.textContent)"), ['Overview', 'Campaign Analytics', 'Utility Analysis', 'Bundle Activity']);
  assert.equal(await first.evaluate("document.querySelector('.f11-tabs [aria-selected=true]').textContent"), 'Overview');
  assert.ok(!calls.some(call => call.path.endsWith('/analytics')));
  const tab = async name => {
    const target = 'document.getElementById(' + JSON.stringify('f11-'+['Overview','Campaign Analytics','Utility Analysis','Bundle Activity'].indexOf(name)) + ')';
    await until(first,'!!'+target,'Dashboard tab '+name);
    await first.evaluate(target+'.click()');
  };
  await has(first,'Fixture due product');
  await has(first, 'Product name unavailable');
  await has(first, '2 of 7 priority batches');
  assert.equal(await first.evaluate("!!document.querySelector('.f11-overview .f11-range')"), false);
  const cards = "document.querySelector('.f11-overview > .f11-kpis')";
  const values = () => first.evaluate("[..." + cards + ".querySelectorAll('strong')].map(e=>e.textContent)");
  assert.deepEqual(await first.evaluate("[..." + cards + ".querySelectorAll('h2')].map(e=>e.textContent.trim())"), ['Store Revenue','Completed Paid Orders','Recommendation Clicks','Batches to Prioritize']);
  assert.equal(await first.evaluate(cards + ".querySelector('footer').textContent"), 'No active campaign');
  assert.equal(await first.evaluate("document.querySelector('.f11-daily').innerText.includes('No active campaign.')"), true);
  assert.equal(await first.evaluate("document.querySelector('.f11-top-selling')"), null);
  assert.equal(await first.evaluate(`!!document.querySelector('a[href="/store/batches"]')`), false);
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-kpi strong')].map(node=>node.textContent)"), ['—', '—', '—', '7']);
  assert.ok(calls.some(call => call.path === '/api/products/13'));
  assert.ok(calls.some(call => call.path === '/api/products/999'));
  assert.ok(!calls.some(call => call.path === '/api/products' && new URLSearchParams(call.search).get('pageSize') === '100'));
  const currentPanel = "document.querySelector('[aria-label=\"Current Campaign\"]')";
  const summary = () => first.evaluate("[..." + currentPanel + ".querySelectorAll('dd')].map(node => node.textContent)");
  const shot = async name => {
    await first.evaluate('window.scrollTo(0,0)');
    await first.evaluate("Promise.allSettled(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished))");
    await capture(first, 'active-' + name);
  };
  const refreshOverview = async expectedIds => {
    const start = calls.length;
    await until(first, "!document.querySelector('[aria-label=\"Refresh dashboard\"]').disabled", 'Ready to refresh');
    await first.evaluate("document.querySelector('[aria-label=\"Refresh dashboard\"]').click()");
    await until(first, "!document.querySelector('[aria-label=\"Refresh dashboard\"]').disabled", 'Finished refresh');
    const refreshed = calls.slice(start);
    if (await first.evaluate("document.getElementById('f11-0').getAttribute('aria-selected') === 'true'")) {
      assert.equal(refreshed.filter(call => call.path === '/api/dashboard/bundle-additions' && !call.search).length, 1);
    }
    for (const path of ['/api/storefront/active-layout', '/api/utility/expiry-push-batches']) {
      assert.equal(refreshed.filter(call => call.path === path && call.method === 'GET').length, 1, path);
    }
    assert.ok(refreshed.every(call => call.method === 'GET'));
    const paths = refreshed.filter(call => call.path.endsWith('/analytics')).map(call => call.path);
    assert.deepEqual(paths, expectedIds.map(id => '/api/dashboard/campaigns/' + id + '/analytics'));
  };
  assert.equal(await first.evaluate(cards + ".querySelector('[data-variant=inventory] footer').textContent"), 'Store · 25-11-2026');
  assert.equal(await first.evaluate(currentPanel + ".querySelector('button, header span, dl')"), null);
  await has(first,'156 · 65%');
  await has(first,'652');
  await first.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1400,deviceScaleFactor:1,mobile:false});
  await shot('none');
  for (const [scenario, expected] of [['mined','156 · 100%'],['manual','84 · 100%'],['empty','0 · —'],['large','1 · <0.1%']]) {
    donutScenario = scenario;
    await refreshOverview([]);
    await has(first,expected);
    await shot('donut-'+scenario);
  }
  state.holdBundles = true;
  donutScenario = 'inconsistent';
  await first.evaluate("document.querySelector('[aria-label=\"Refresh dashboard\"]').click()");
  await until(first,"!!document.querySelector('.f11-bundle-loading') && !document.querySelector('.f11-bundle-summary svg[role=img]')",'Bundle loading skeleton');
  await shot('loading');
  state.holdBundles = false;
  await has(first,'Bundle activity data unavailable.');
  assert.equal(await first.evaluate("document.querySelector('.f11-bundle-summary svg[role=img]')"),null);
  state.additionStatus = 500;
  await refreshOverview([]);
  await shot('donut-error');
  state.additionStatus = 200;
  donutScenario = 'mixed';
  await first.evaluate("document.querySelector('.f11-bundle-summary [role=alert] button').click()");
  await has(first,'156 · 65%');
  activeCampaign = true;
  overviewFixtureId = 42;
  await refreshOverview([42]);
  await has(first, '245.000');
  assert.deepEqual(await values(), ['245.000', '2', '8', '7']);
  assert.deepEqual(await summary(), ['Layout B', '25-11-2026 · 00:00', '0Partial']);
  await shot('revenue');
  analyticsState.interactions = 'PARTIAL';
  await refreshOverview([42]);
  assert.deepEqual(await summary(), ['Layout B', '25-11-2026 · 00:00', '3Partial']);
  await shot('partial');
  analyticsState.interactions = 'UNAVAILABLE';
  await refreshOverview([42]);
  assert.deepEqual(await summary(), ['Layout B', '25-11-2026 · 00:00', 'Unavailable']);
  await shot('interaction-unavailable');
  analyticsState.interactions = undefined;
  await refreshOverview([42]);
  const plot = "document.querySelector('.f11-daily svg')";
  const tip = "document.querySelector('.f11-daily-tip')";
  assert.equal(await first.evaluate(plot + ".querySelectorAll('path[fill=none]').length"), 2, 'Rollback leaves disjoint segments');
  scenario = 'single'; await refreshOverview([42]);
  assert.equal(await first.evaluate(plot + ".querySelectorAll('circle[fill=transparent]').length"), 1);
  assert.deepEqual(await summary(), ['Layout A', '23-11-2026 · 00:00', '0Partial']);
  await shot('single');
  await first.call('Emulation.setDeviceMetricsOverride', { width: 320, height: 2150, deviceScaleFactor: 1, mobile: false });
  assert.ok(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'));
  await shot('long-name');
  scenario = 'weekly';
  await refreshOverview([42]);
  happyInventory = true;
  const inventoryStart = calls.length;
  await refreshOverview([42]);
  await has(first, groceries[0]);
  assert.deepEqual(calls.slice(inventoryStart).filter(c => /^\/api\/products\/\d+$/.test(c.path)).map(c=>c.path).sort(),
    groceries.map((_,i)=>'/api/products/'+(110+i)));
  await has(first, '5 of 12 priority batches');
  assert.equal(await first.evaluate("document.querySelectorAll('.f11-inventory tbody tr').length"),5);
  const { activeLayout: { campaign, layout }, analytics } = activeScenario();
  assert.deepEqual(campaignList().filter(c => c.status === 'ACTIVE'), [campaign]);
  assert.equal(campaign.campaignId, analytics.campaignId);
  assert.equal(layout.campaignId, campaign.campaignId);
  assert.equal(layout.role, 'B');
  assert.equal(layout.layoutId, campaign.layoutBId);
  assert.equal(campaign.selectedLayoutId, campaign.layoutBId);
  assert.equal(analytics.selectedLayoutId, campaign.layoutBId);
  assert.equal(campaign.activatedAt, '2026-11-18T17:00:00Z');
  assert.deepEqual(analytics.intervals, [{ startAt: campaign.activatedAt, endAt: null, layoutId: campaign.layoutBId }]);
  assert.deepEqual(analytics.dailyRevenue.map(row => row.date), Array.from({ length: 7 }, (_, i) => '2026-11-' + (19 + i)));
  assert.equal(analytics.storeRevenue, 39400000);
  assert.deepEqual(await values(), ['39.400.000', '146', '8', '12']);
  assert.deepEqual(await summary(), ['Layout B', '19-11-2026 · 00:00', '3']);
  const viewports = [[1920,1080],[1440,900],[1366,768],[1280,800],[1024,768],[768,1024],[430,932],[390,844],[375,812],[320,568]];
  for (const role of ['STORE_ADMIN','MERCHANDISER']) {
    state.role = role;
    await reload(first);
    await has(first, groceries[0]);
    await has(first,'156 · 65%');
    for (const [width,height] of viewports) {
      await first.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
      await first.evaluate("document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))");
      const layout = await first.evaluate(`(()=> {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const donut = rect('.f11-bundle-summary svg[role=img]');
        const range = document.createRange(); range.selectNodeContents(document.querySelector('.f11-card-value strong'));
        return { fullWidth:document.documentElement.scrollWidth, width:document.documentElement.clientWidth,
          donutRatio:donut.width/donut.height, numberLines:range.getClientRects().length,
          inventoryLeft:rect('.f11-inventory').left, revenueLeft:rect('.f11-daily').left };
      })()`);
      assert.ok(layout.fullWidth <= layout.width && Math.abs(layout.donutRatio-1)<0.01);
      assert.ok(Math.abs(layout.inventoryLeft-layout.revenueLeft)<1);
      if (artifacts) {
        const {cssContentSize} = await first.call('Page.getLayoutMetrics');
        const {data} = await first.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
          clip:{x:0,y:0,width,height:Math.ceil(cssContentSize.height),scale:1}});
        writeFileSync(join(artifacts,'audit-'+role+'-'+width+'.png'),Buffer.from(data,'base64'));
      }
      assert.equal(layout.numberLines,1,'KPI amount stays on one line');
      console.log('AUDIT',role,width,JSON.stringify(layout));
    }
  }
  for (const width of [539,540,541,559,560,561,767,769,799,800,801,819,820,821,899,900,901,1023,1025]) {
    await first.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    assert.ok(await first.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.f11-overview .f11-panel,.f11-overview .f11-metric')].every(el=>el.scrollWidth<=el.clientWidth+1)"),'Panel contents fit at '+width);
  }
  await first.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  for (const zoom of [1.25,1.5,2]) {
    await first.evaluate("document.documentElement.style.zoom="+zoom);
    assert.ok(await first.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.f11-overview .f11-panel,.f11-overview .f11-metric')].every(el=>el.scrollWidth<=el.clientWidth+1)"),'Content zoom '+zoom);
  }
  await first.evaluate("document.documentElement.style.zoom=''");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await first.call('Emulation.setDeviceMetricsOverride', {width, height:width < 400 ? 2900 : width <= 1024 ? 2200 : 1400, deviceScaleFactor:1, mobile:false});
    await until(first, plot + "?.querySelectorAll('circle[fill=transparent]').length===7", 'Seven recorded days');
    await until(first, 'document.documentElement.scrollWidth <= innerWidth', 'No overflow at ' + width);
    await shot('week-'+width);
    const [rect, chart] = await first.evaluate("[" + currentPanel + ", document.querySelector('.f11-daily')].map(el => el.getBoundingClientRect().toJSON())");
    if (width === 1440) {
      assert.equal(rect.top, chart.top);
      assert.equal(rect.height, chart.height);
      assert.ok(rect.left > chart.right);
      if (artifacts) {
        const inventory = await first.evaluate("document.querySelector('.f11-inventory').getBoundingClientRect().toJSON()");
        const donut = await first.evaluate("document.querySelector('.f11-bundle-summary').getBoundingClientRect().toJSON()");
        const donutImage = await first.call('Page.captureScreenshot',{format:'png',clip:{x:donut.x,y:donut.y,width:donut.width,height:donut.height,scale:1}});
        writeFileSync(join(artifacts,'bundle-overview.png'),Buffer.from(donutImage.data,'base64'));
        const crop = { x:inventory.x, y:inventory.y, width:inventory.width, height:inventory.height, scale:1 };
        const detail = await first.call('Page.captureScreenshot',{ format:'png', clip:crop });
        writeFileSync(join(artifacts,'inventory-detail.png'),Buffer.from(detail.data,'base64'));
        const clip = { x: rect.x - 6, y: rect.y - 6, width: rect.width + 12, height: rect.height + 12, scale: 2 };
        const image = await first.call('Page.captureScreenshot', { format: 'png', clip });
        writeFileSync(join(artifacts, 'active-summary.png'), Buffer.from(image.data, 'base64'));
      }
    } else if (width <= 768) assert.ok(rect.top > chart.bottom);
  }
  happyInventory = false;
  unavailableRevenue = true;
  await refreshOverview([42]);
  assert.deepEqual(await summary(), ['Layout B', '19-11-2026 · 00:00', '3']);
  assert.deepEqual(await values(), ['—','—','8','7']);
  unavailableRevenue = false;
  scenario = 'large';
  await refreshOverview([42]);
  for (const width of [1440,1024,768,390,320]) {
    await first.call('Emulation.setDeviceMetricsOverride', { width, height: width < 400 ? 1400 : 1000, deviceScaleFactor: 1, mobile: false });
    assert.deepEqual(await values(), ['932.000.000.000','2','8','7']);
    assert.equal(await first.evaluate("document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.f11-overview .f11-metric')].every(e=>e.scrollWidth <= e.clientWidth)"), true);
    assert.equal(await first.evaluate(plot + ".querySelectorAll('circle[fill=transparent]').length"), longDays.length);
    await shot('full-'+width);
    const hit = await first.evaluate("(()=>{const r="+plot+".querySelector('circle[fill=transparent]').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
    if (width===1440) {
      await first.call('Input.dispatchMouseEvent',{type:'mouseMoved',...hit});
      await until(first,tip+"?.textContent.includes('01-12-2025')",'Hover first day');
      await first.call('Input.dispatchMouseEvent', {type:'mouseMoved',x:10,y:10});
      await first.evaluate(plot+'.focus()');
      await until(first, tip + "?.textContent.includes('01-12-2025')", 'Keyboard focus shows first point');
      assert.equal(await first.evaluate(tip + ".querySelector('strong').textContent"), longDays[0].revenue.toLocaleString('vi-VN')+' VND');
      await capture(first,'tooltip-first');
      await first.call('Input.dispatchKeyEvent',{type:'keyDown',key:'End'});
      await until(first,tip+"?.textContent.includes('02-02-2026')",'Focus last day');
      await capture(first,'active-tooltip');
      await first.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape'});
      assert.equal(await first.evaluate(tip),null);
    }
    if (width===390) {
      await first.call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      await first.call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[hit]});
      await first.call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await until(first,tip+"?.textContent.includes('01-12-2025')",'Tap first revenue point');
      await first.call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:8,y:8}]});
      await first.call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await until(first, tip+"===null", 'Tap outside closes tooltip');
      await first.call('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
  }
  await first.call('Emulation.setDeviceMetricsOverride', { width:1440, height:1000, deviceScaleFactor:1, mobile:false });
  inventoryError = true;
  await refreshOverview([42]);
  assert.deepEqual(await values(), ['932.000.000.000','2','8','Unable to load']);
  await shot('inventory-error');
  inventoryError = false;
  scenario = 'rollback';
  unavailableRevenue = true;
  await refreshOverview([42]);
  assert.deepEqual(await summary(), ['Layout B', '25-11-2026 · 00:00', '0Partial']);
  assert.deepEqual(await values(), ['—','—','8','7']);
  assert.match(await first.evaluate(cards + ".querySelector('[data-variant=clicks] footer').textContent"), /Partial/);
  await shot('unavailable');
  unavailableRevenue = false;
  analyticsState.analyticsStatus = 500;
  await refreshOverview([42]);
  await has(first, 'Retry loading');
  assert.deepEqual(await values(), ['Unable to load','Unable to load','Unable to load','7']);
  assert.deepEqual(await summary(), ['Layout B', '25-11-2026 · 00:00', 'Unavailable']);
  assert.equal(await first.evaluate(currentPanel + ".querySelectorAll('[role=alert] button').length"), 1);
  await shot('error');
  analyticsState.analyticsStatus = 200;
  await click(first, 'Retry loading'); await has(first, '245.000');
  overviewFixtureId = 43;
  await refreshOverview([43]);
  await until(first, currentPanel + ".querySelector('dl div:last-child dd')?.textContent === '0'", 'Verified zero revenue');
  zeroInventory = true;
  await refreshOverview([43]);
  assert.deepEqual(await values(), ['0','0','0','0']);
  assert.equal(await first.evaluate(cards + ".querySelector('[data-variant=inventory] footer').textContent"), 'Store');
  assert.equal(await first.evaluate(cards + ".querySelector('small').textContent"), 'VND');
  await shot('zero');
  zeroInventory = false;
  activeCampaign = false;
  await refreshOverview([]);
  await has(first, 'No active campaign.');
  layoutStatus = 500;
  await refreshOverview([]);
  await has(first, 'Retry loading');
  assert.doesNotMatch(await first.evaluate(currentPanel + '.innerText'), /No active campaign|Weekend essentials|View campaign/);
  layoutStatus = 200;
  await click(first, 'Retry loading'); await has(first, 'No active campaign.');
  activeCampaign = true;
  await first.evaluate(`document.querySelector('[aria-label="Refresh dashboard"]').click()`);
  await has(first, 'Layout B');
  await has(first, 'Weekend essentials');
  const campaignScope = "document.querySelector('#f11-1-panel')";
  const campaignPicker = value => select(first, 'Campaign', value, campaignScope);
  const reportPicker = value => select(first, 'Simulation report', value, campaignScope);
  const beforeView = calls.length;
  await click(first, 'View campaign');
  await has(first, 'Daily Store Revenue');
  await has(first, 'Selected Layout');
  await has(first, 'Applied Layout');
  assert.equal(await first.evaluate("document.querySelector('#f11-1-panel select').value"), '43');
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-analytics-metrics > div > dd:first-of-type')].map(node=>node.textContent.replace(/\\s/g,''))"), ['0₫', '0', '0', '0']);
  assert.equal(calls.filter(call => call.path.endsWith('/reports')).length, 0, 'Reports load only when viewing simulation');
  assert.ok(calls.slice(beforeView).every(call => call.method === 'GET'));
  await shot('view-campaign');
  await click(first, 'Simulation Results'); await has(first, 'No saved simulation reports');
  await click(first, 'Live Results');
  await tab('Overview');
  checks.push('Overview pending analytics, date presets and validation, product fallback, active and inactive campaign states and campaign navigation');
  await first.evaluate("document.getElementById('f11-0').focus()");
  await first.call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await until(first,"document.getElementById('f11-1').getAttribute('aria-selected')==='true'",'Arrow keys switch dashboard tabs');
  await tab('Utility Analysis');
  const utilityScore = value => until(first, `document.querySelector('.f11-utility-score strong')?.textContent === ${JSON.stringify(value)}`, 'utility score ' + value);
  await utilityScore('219,430001');
  await has(first, 'Completed');
  assert.equal(await first.evaluate("document.querySelector('.f11-utility-picker select').selectedOptions[0].textContent.trim().startsWith('Latest snapshot')"), true);
  await select(first, 'Utility snapshot', '16');
  await utilityScore('48,125');
  await click(first, 'Next page'); await has(first, 'Page 2');
  assert.equal(await first.evaluate("document.querySelectorAll('.f11-utility-table .f11-utility-badge').length"), 0, 'Page two does not mark its first item latest');
  await first.evaluate("document.querySelector('.f11-utility-table button').click()");
  await utilityScore('0');
  assert.equal(await first.evaluate("document.querySelector('.f11-utility-table .f11-utility-viewing').textContent"), 'Viewing');
  assert.ok(calls.some(call => call.path === '/api/dashboard/snapshot-utilities' && new URLSearchParams(call.search).get('snapshotId') === '17'));
  await click(first, 'Previous page'); await has(first, 'Page 1');
  await utilityScore('0');
  checks.push('Latest snapshot, dropdown and history selection, server pagination and a true zero score');
  const bundlePath = '/api/dashboard/bundle-additions';
  const bundleScope = "document.querySelector('#f11-3-panel')";
  const bundlePreset = value => select(first, 'Date range', value, bundleScope);
  const bundleRows = count => until(first, `document.querySelectorAll('.f11-bundle-breakdown tbody tr').length === ${count}`, 'Bundle Activity contains ' + count + ' days');
  assert.ok(calls.filter(call => call.path === bundlePath).every(call => call.search === '' && call.method === 'GET'));
  donutScenario = 'legacy';
  await tab('Overview');
  await refreshOverview([43]);
  const beforeDetails = calls.filter(call => call.path === bundlePath).length;
  await click(first,'View details');
  await bundleRows(30);
  assert.equal(calls.filter(call => call.path === bundlePath).length,beforeDetails);
  assert.equal(await first.evaluate("document.activeElement.id"),'f11-3');
  await shot('bundle-details');
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-bundle-activity .f11-kpi strong')].map(node=>node.textContent)"), ['27', '71', '17', '10']);
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-bundle-breakdown tbody tr:first-child td')].map(node=>node.textContent)"), ['3','2','5','13']);
  await until(first, "document.querySelector('.f11-bundle-hit').getClientRects().length > 0", 'Chart targets visible');
  await first.evaluate("document.querySelector('.f11-bundle-hit').focus()");
  await first.call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await has(first, 'Recommended bundles: 0');
  await first.evaluate("document.querySelector('.f11-bundle-breakdown summary').click()");
  assert.equal(await first.evaluate("document.querySelector('.f11-bundle-breakdown').open"), false);
  await first.evaluate("document.querySelector('.f11-bundle-breakdown summary').click()");
  holdSevenDays = true;
  const beforeSlow = calls.length;
  await bundlePreset('7');
  await until(first, "!document.querySelector('.f11-bundle-breakdown')", 'Stale table hidden on filter change');
  for (let attempt = 0; attempt < 100 && calls.length === beforeSlow; attempt++) await sleep(50);
  assert.ok(calls.slice(beforeSlow).some(call => call.path === bundlePath), 'Slow request was in flight');
  await bundlePreset('90');
  await bundleRows(90);
  holdSevenDays = false;
  await sleep(150);
  await bundleRows(90);
  await bundlePreset('7');
  await bundleRows(7);
  await select(first, 'Campaign filter', '42');
  await bundleRows(7);
  assert.ok(calls.some(call => call.path === bundlePath && new URLSearchParams(call.search).get('campaignId') === '42'));
  await tab('Overview');
  await click(first,'View details');
  await bundleRows(30);
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-bundle-filters select')].map(s=>s.value)"),['30','']);
  await bundlePreset('7');
  await select(first,'Campaign filter','42');
  await bundleRows(7);
  checks.push('Bundle lazy load, 7/30/90 presets, KPI and daily mapping, keyboard chart, collapse, campaign and stale response protection');
  await tab('Campaign Analytics');
  await campaignPicker('44'); await has(first, 'Daily Store revenue is unavailable');
  await campaignPicker('45'); await has(first, 'Published fixture campaign');
  await campaignPicker('42'); await has(first, 'End date');
  await click(first, 'Simulation Results');
  await has(first, 'Layout Comparison'); await has(first, 'Simulated results');
  await until(first, "document.querySelector('.f11-report-picker select')?.value === '73'", 'Newest report wins timestamp tie by report ID');
  await has(first, 'Transactions evaluated'); await has(first, 'Revision 1'); await has(first, 'Revision 2');
  holdHistoricalReport = true;
  await reportPicker('71');
  const historicalDeadline = Date.now() + 12000;
  while (!calls.some(call => call.path === '/api/campaign-reports/71') && Date.now() < historicalDeadline) await sleep(50);
  assert.ok(calls.some(call => call.path === '/api/campaign-reports/71'));
  assert.equal(await first.evaluate("document.body.innerText.includes('Transactions evaluated')"), false);
  await reportPicker('72');
  await has(first, 'A: 2 products, B: 3 products');
  holdHistoricalReport = false;
  await reportPicker('71'); await has(first, 'Historical comparison: baseline A was measured in full.');
  await reportPicker('72'); await has(first, 'A: 2 products, B: 3 products');
  const reportReads = calls.filter(call => call.path.startsWith('/api/campaign-reports/')).length;
  await click(first, 'Live Results'); await has(first, 'Daily Store Revenue');
  await click(first, 'Simulation Results'); await has(first, 'Revision 2');
  assert.equal(calls.filter(call => call.path.startsWith('/api/campaign-reports/')).length, reportReads);
  checks.push('Campaign statuses and metadata, lazy reports, newest and historical reports, stale detail protection and mode persistence');
  await until(first,`!document.querySelector('[aria-label="Refresh dashboard"]').disabled`,'Dashboard idle');
  const selections=await first.evaluate('[...document.querySelectorAll(".f11-dashboard input,.f11-dashboard select")].map(e=>e.value)');const reads=calls.length;state.holdDashboard=true;
  await first.evaluate(`(()=>{const b=document.querySelector('[aria-label="Refresh dashboard"]');b.click();b.click()})()`);await sleep(200);
  assert.equal(await first.evaluate(`document.querySelector('[aria-label="Refresh dashboard"]').disabled`),true);
  assert.deepEqual(await first.evaluate('[...document.querySelectorAll(".f11-dashboard input,.f11-dashboard select")].map(e=>e.value)'),selections);
  state.holdDashboard=false;await until(first,`!document.querySelector('[aria-label="Refresh dashboard"]').disabled`,'Refresh finished');
  const refreshed=calls.slice(reads);
  for(const path of ['/api/campaigns','/api/storefront/active-layout','/api/utility/expiry-push-batches','/api/campaigns/42/reports','/api/campaign-reports/72'])assert.equal(refreshed.filter(c=>c.path===path).length,1,'Refresh once '+path);
  assert.equal(refreshed.filter(c=>c.path==='/api/dashboard/snapshot-utilities').length,3);
  assert.equal(refreshed.filter(c=>c.path==='/api/dashboard/bundle-additions').length,1);
  assert.equal(new Set(refreshed.map(c=>c.path+c.search)).size,refreshed.length);
  assert.deepEqual(await first.evaluate('[...document.querySelectorAll(".f11-dashboard input,.f11-dashboard select")].map(e=>e.value)'),selections);
  checks.push('Refresh all panels once, preserve filters and report selection, block double click');
  await tab('Utility Analysis');
  await utilityScore('0');
  missingUtilitySnapshot = 17;
  await first.evaluate(`document.querySelector('[aria-label="Refresh dashboard"]').click()`);
  await has(first, 'The selected snapshot is no longer available.');
  assert.equal(await first.evaluate("!!document.querySelector('.f11-utility-score strong')"), false);
  await click(first, 'View latest snapshot');
  await utilityScore('219,430001');
  missingUtilitySnapshot = undefined;
  await tab('Campaign Analytics'); await has(first, 'Transactions evaluated');
  const coverage = await first.evaluate("[...document.querySelectorAll('.f11-simulation-table tbody tr:last-child td strong')].map(node=>node.textContent)");
  assert.match(coverage[0], /^0%/); assert.equal(coverage[1], 'N/A');
  checks.push('Merchandiser route/nav, snapshot pagination/precision, ended campaign filter, saved F08 report/revisions/null/zero/nExceedsBaseline');
  for (const width of [1440,1024,768,390,320]) {
    await first.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(150);
    assert.equal(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no page overflow '+width);
    assert.equal(await first.evaluate("document.querySelector('.f11-dashboard h1').getBoundingClientRect().top < innerHeight"), true, 'dashboard heading visible '+width);
    await tab('Campaign Analytics');
    assert.equal(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Campaign Analytics has no overflow '+width);
    if (width === 390 || width === 1440) {
      await first.call('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 1600 : 1180, deviceScaleFactor: 1, mobile: false });
      await first.evaluate('window.scrollTo(0,0)');
      await capture(first, 'campaign-simulation-'+width);
    }
    await tab('Utility Analysis');
    assert.equal(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Utility Analysis has no page overflow '+width);
    if (width === 390 || width === 1440) {
      if (width === 390) await first.call('Emulation.setDeviceMetricsOverride', { width, height: 1600, deviceScaleFactor: 1, mobile: false });
      await first.evaluate('window.scrollTo(0,0)');
      await capture(first, 'utility-analysis-'+width);
    }
    await tab('Bundle Activity');
    assert.equal(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Bundle Activity has no page overflow '+width);
    if (width === 390 || width === 1440) {
      await first.call('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 1750 : 1450, deviceScaleFactor: 1, mobile: false });
      await first.evaluate('window.scrollTo(0,0)');
      await capture(first, 'bundle-activity-'+width);
    }
    await tab('Overview');await capture(first, 'dashboard-'+width);
    for (const [index, name] of ['revenue','current-campaign','top-selling','inventory'].entries()) {
      await first.evaluate(`document.querySelectorAll('.f11-panel')[${index}].scrollIntoView({block:'start'})`);
      await capture(first, name+'-'+width);
    }
    await first.evaluate('window.scrollTo(0,0)');
  }
  checks.push('No document overflow at 1440, 1024, 768, 390, 320; screenshots captured');
  await first.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await tab('Bundle Activity');
  await bundlePreset('custom');
  await input(first, '[aria-label="From"]', '01/01/2026');
  await input(first, '[aria-label="To"]', '01/04/2026');
  await has(first, 'Choose 1–90 days');
  await until(first,`!document.querySelector('[aria-label="Refresh dashboard"]').disabled`,'Dashboard idle after invalid draft');
  const invalidReads = calls.length;
  await select(first, 'Campaign filter', '');
  await sleep(100);
  assert.ok(!calls.slice(invalidReads).some(call => call.path === bundlePath), 'No request while the custom range is invalid');
  await input(first, '[aria-label="To"]', '31/03/2026');
  await bundleRows(90);
  await input(first, '[aria-label="To"]', '01/01/2026');
  await bundleRows(1);
  await has(first, 'No bundle additions in this period.');
  assert.deepEqual(await first.evaluate("[...document.querySelectorAll('.f11-bundle-activity .f11-kpi strong')].map(node=>node.textContent)"), ['0','0','0','0']);
  assert.equal(await first.evaluate("document.querySelectorAll('.f11-bundle-dot').length"), 2);
  bundleCampaignMissing = true;
  const campaignReads = calls.filter(call => call.path === '/api/campaigns').length;
  await select(first, 'Campaign filter', '42');
  await has(first, 'The selected campaign is no longer available.');
  for (let attempt = 0; attempt < 100 && calls.filter(call => call.path === '/api/campaigns').length === campaignReads; attempt++) await sleep(50);
  assert.ok(calls.filter(call => call.path === '/api/campaigns').length > campaignReads);
  await click(first, 'Show all campaigns');
  await bundleRows(1);
  bundleCampaignMissing = false;
  await shot('bundle-custom');
  state.additionStatus = 400;
  await bundlePreset('30');
  await first.evaluate("document.querySelector('[aria-label=\"Refresh dashboard\"]').click()");
  await has(first, 'server rejected');
  state.additionStatus = 200;
  await click(first, 'Retry loading');
  await bundleRows(30);
  await tab('Campaign Analytics'); await has(first, 'Transactions evaluated');
  failedReport = 71;
  await reportPicker('71'); await has(first, 'The service is temporarily unavailable.');
  failedReport = undefined; await click(first, 'Retry loading'); await has(first, 'Historical comparison: baseline A was measured in full.');
  state.reportStatus = 404;
  await reportPicker('72'); await has(first, 'selected report was not found');
  assert.equal(await first.evaluate("document.querySelector('.f11-report-picker select').value"), '');
  state.reportStatus = 200;
  await click(first, 'Live Results');
  missingCampaign = 44;
  await campaignPicker('44');
  await has(first, 'Select another Store campaign');
  await click(first, 'Choose another campaign');
  await has(first, 'Select a campaign to view its performance.');
  missingCampaign = undefined;
  await campaignPicker('42');
  await has(first, 'Daily Store Revenue');
  for (const width of [1440,768,390,320]) {
    await first.call('Emulation.setDeviceMetricsOverride', { width, height: width <= 390 ? 1600 : 1180, deviceScaleFactor: 1, mobile: false });
    await first.evaluate('window.scrollTo(0,0)');
    assert.equal(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'Live Results fits '+width);
    if (width === 1440 || width === 390) await capture(first, 'campaign-live-'+width);
  }
  checks.push('Campaign and report 404, report retry and live analytics');
  await first.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  happyInventory = true;
  donutScenario = 'mixed';
  state.role = 'STORE_ADMIN'; await reload(first); await has(first, 'Store Dashboard'); await has(first, 'View batches');
  await has(first, groceries[0]);
  await first.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1400,deviceScaleFactor:1,mobile:false});
  await has(first,'721');
  await shot('admin');
  await first.evaluate("document.querySelector('.f11-inventory header a').click()");
  await until(first,"location.pathname === '/store/batches' && document.querySelector('h1')?.textContent === 'Inventory Batches'",'F02 inventory navigation');
  await capture(first,'inventory-f02');
  happyInventory = false;
  await navigate(first,'/store/dashboard'); await has(first,'View batches'); await tab('Campaign Analytics'); await has(first, 'Applied Layout');
  assert.equal(await first.evaluate("document.querySelector('#f11-1-panel select').value"), '43'); await tab('Utility Analysis'); await has(first, '219,430001');
  checks.push('Store Admin direct dashboard route after session restore');
  state.snapshotStatus = 403; await reload(first); await has(first, '24-11-2026'); await tab('Utility Analysis'); await has(first, 'do not have permission');
  state.snapshotStatus = 200; state.empty = true; state.noTransactions = true; await click(first, 'Retry loading');
  // The Store has no transactions: the guidance panel replaces the message (English text and the F04 import button for a Store Admin).
  await until(first, "!!document.querySelector('[data-guidance=no-transaction-data]')", 'no-transaction guidance');
  assert.equal(await first.evaluate("document.querySelector('[data-guidance=no-transaction-data]').innerText.includes('This store has no transaction data yet. Import sales transactions to start.')"), true);
  assert.equal(await first.evaluate("document.body.innerText.includes('No completed snapshots.')"), false, 'the plain message is replaced');
  await first.evaluate("window.__push = history.pushState; window.__pushed = []; history.pushState = (state, title, url) => { window.__pushed.push(url); }");
  await click(first, 'Import transactions');
  assert.deepEqual(await first.evaluate('window.__pushed'), ['/store/transactions/import'], 'the button opens the F04 import');
  await first.evaluate('history.pushState = window.__push');
  // The Store has sales data: the plain message stays and no guidance claims missing data.
  state.noTransactions = false; await reload(first);await tab('Utility Analysis'); await has(first, 'No completed snapshots.');
  assert.equal(await first.evaluate("!document.querySelector('[data-guidance=no-transaction-data]')"), true, 'no guidance while the Store has transactions');
  state.additionNetwork = true; await tab('Bundle Activity'); await first.evaluate("document.querySelector('[aria-label=\"Refresh dashboard\"]').click()"); await has(first, 'Check your connection');
  state.additionNetwork = false; await click(first, 'Retry loading'); await bundleRows(30);
  checks.push('Independent 403 permission state, empty snapshots, network failure and retry');
  if (!process.argv.includes('--production')) {
    await tab('Overview');
    await first.evaluate("(async()=>{const fixture = await import('/tests/f11/overview.browser-fixture.ts'); window.unmountOverviewFixture = fixture.mountOverviewFixture();})()");
    await has(first, 'Jasmine Rice 5 kg');
    await has(first, 'Layout B');
    assert.equal(await first.evaluate("document.querySelectorAll('.f11-top-selling li').length"), 5);
    await has(first, 'No revenue recorded yet.');
    assert.equal(await first.evaluate("document.querySelectorAll('.f11-daily svg').length"), 0, 'Legacy sales fixture cannot supply campaign revenue');
    await until(first, "![...document.querySelectorAll('.f11-dashboard [aria-label=\"Refresh dashboard\"]')].some(button=>button.disabled)", 'Fixture dashboard idle');
    const preview = "document.querySelector('.f11-dashboard:not([hidden])')";
    const dateReads = calls.length;
    await select(first, 'Date range', '7', preview);
    await select(first, 'Date range', 'custom', preview);
    await until(first, `!!document.querySelector('[aria-label="Overview from"]')`, 'Custom range fields');
    await input(first, '[aria-label="Overview from"]', '01/01/2026');
    await first.evaluate(`document.querySelector('[aria-label="Overview from"]').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`);
    await until(first, `document.querySelector('[aria-label="Overview from"]').getAttribute('aria-invalid') === 'true'`, 'Custom range rejects more than 90 days');
    await select(first, 'Date range', '30', preview);
    assert.equal(calls.length, dateReads, 'Sales date range does not send API requests while pending');
    await first.call('Page.bringToFront');
    for (const width of [1440,1024,768,390,320]) {
      await first.call('Emulation.setDeviceMetricsOverride', { width, height: width === 390 ? 2050 : 1120, deviceScaleFactor: 1, mobile: false });
      await first.evaluate('window.scrollTo(0,0)');
      assert.equal(await first.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
      assert.equal(await first.evaluate("[...document.querySelector('.f11-dashboard:not([hidden]) .f11-kpis').children].every(card=>card.scrollWidth<=card.clientWidth)"), true, 'Metric values fit '+width);
      await capture(first, 'overview-v2-fixture-'+width);
    }
    await first.evaluate("(async()=>{const fixture=await import('/tests/f11/overview.browser-fixture.ts');window.removePartial=fixture.mountPartialMetricFixture();})()");
    await has(first, 'Observed periods');
    for (const width of [320,390,768,1024,1440]) {
      await first.call('Emulation.setDeviceMetricsOverride', { width, height: 1120, deviceScaleFactor: 1, mobile: false });
      assert.ok(await first.evaluate("(()=>{const card=document.querySelector('.f11-dashboard:not([hidden]) .f11-kpis > div:last-child article');return card.innerText.includes('Partial') && card.querySelector('strong').textContent==='0' && card.scrollWidth<=card.clientWidth})()"));
    }
    await first.evaluate('window.removePartial();window.unmountOverviewFixture()');
  }
  await tab('Campaign Analytics');
  const analyticsSection = campaignScope;
  await until(first, `!${analyticsSection}.querySelector('select').disabled`, 'analytics campaign list loaded');
  await campaignPicker('');
  assert.equal(await first.evaluate("!!document.querySelector('.f11-analytics-details')"), false);
  analyticsState.heldCampaignId = 42;
  await campaignPicker('42'); await has(first, 'Loading campaign analytics');
  analyticsState.heldCampaignId = undefined;
  await has(first, '245.000');
  const totals = () => first.evaluate(`[...${analyticsSection}.querySelectorAll('.f11-totals > div')].map(metric => metric.querySelector('dd').textContent)`);
  assert.deepEqual((await totals()).map(value => value.replace(/\s/g, '')), ['245.000₫', '2', '8', '0']);
  await has(first, '2026-11-23 00:00:00'); await has(first, '2026-11-25 00:00:00'); await has(first, 'Partial coverage');
  await has(first, 'CROSS_SELL'); await has(first, 'count attempts');
  await campaignPicker('45'); await has(first, 'No ACTIVE periods recorded');
  await campaignPicker('43'); await has(first, 'Ongoing');
  assert.deepEqual((await totals()).map(value => value.replace(/\s/g, '')), ['0₫', '0', '0', '0']);
  await campaignPicker('44'); await has(first, 'Daily Store revenue is unavailable');
  assert.deepEqual(await totals(), ['Unavailable', 'Unavailable', 'Unavailable', 'Unavailable']);
  await has(first, 'Activation history is unavailable');
  assert.equal(await first.evaluate(`!!${analyticsSection}.querySelector('[role=img]')`), false, 'No chart for unavailable metrics');
  analyticsState.analyticsStatus = 503;
  await campaignPicker('42'); await until(first, `${analyticsSection}.querySelector('[role=alert] button')?.textContent === 'Retry loading'`, 'Analytics error offers retry');
  analyticsState.analyticsStatus = 200; await click(first, 'Retry loading'); await has(first, '245.000');
  analyticsState.analyticsStatus = 404;
  await campaignPicker('43'); await has(first, 'Select another Store campaign');
  assert.equal(await first.evaluate(`${analyticsSection}.querySelector('select').value`), '');
  analyticsState.analyticsStatus = 200;
  await until(first, `!${analyticsSection}.querySelector('select').disabled`, 'analytics campaign list refreshed');
  await campaignPicker('42'); await has(first, '245.000');
  checks.push('Campaign selection, loading, two ACTIVE intervals, partial interaction coverage, verified cold-start zero, unavailable history, independent request retry and 404 refresh');
  await capture(first, 'merged-campaign-analytics');
  const deepLinkStart = calls.length;
  await navigate(first, '/store/dashboard?campaignId=42');
  await has(first, '245.000');
  assert.equal(await first.evaluate("document.querySelector('.f11-tabs [aria-selected=true]').textContent"), 'Campaign Analytics');
  await reload(first); await has(first, '245.000');
  assert.equal(await first.evaluate(campaignScope + ".querySelector('select').value"), '42');

  assert.ok(!calls.slice(deepLinkStart).some(call => call.path === bundlePath));
  const beforeInvalid = calls.length;
  await first.evaluate("history.pushState({}, '', '?campaignId=999'); window.dispatchEvent(new Event('popstate'))");
  await has(first, 'Select another Store campaign');
  assert.equal(await first.evaluate("!!document.querySelector('.f11-analytics-details')"), false);
  assert.ok(!calls.slice(beforeInvalid).some(call => call.path.endsWith('/analytics')));
  await first.evaluate('history.back()'); await has(first, '245.000');
  await first.evaluate('history.forward()'); await has(first, 'Select another Store campaign');

  analyticsState.heldCampaignId = 42;
  await campaignPicker('42'); await has(first, 'Loading campaign analytics');
  await campaignPicker('44'); await has(first, 'Daily Store revenue is unavailable');
  analyticsState.heldCampaignId = undefined;
  await sleep(150);
  assert.deepEqual(await totals(), ['Unavailable', 'Unavailable', 'Unavailable', 'Unavailable']);
  checks.push('Direct link, reload, back/forward, invalid target without fallback and out-of-order campaign analytics');
  overviewFixtureId = 42;
  analyticsState.heldCampaignId = 42;
  const beforeOpen = calls.length;
  await navigate(first, '/store/dashboard'); await has(first, 'Loading campaign analytics');
  assert.deepEqual((await summary()).slice(0, 2), ['Layout B', '25-11-2026 · 00:00']);
  assert.equal(await first.evaluate(cards + ".querySelectorAll('[aria-busy=true]:not([data-variant=inventory])').length"), 3);
  await until(first, "document.querySelector('[role=tab][aria-selected=true]').textContent==='Overview'", 'Opened Overview');
  for (let i = 0; i < 100 && !calls.slice(beforeOpen).some(call => call.path.endsWith('/analytics')); i++) await sleep(20);
  assert.deepEqual(calls.slice(beforeOpen).filter(call => call.path.endsWith('/analytics')).map(call => call.path), ['/api/dashboard/campaigns/42/analytics']);
  await tab('Utility Analysis');
  overviewFixtureId = 43;
  await refreshOverview([]);
  await tab('Overview');
  await until(first, currentPanel + ".querySelector('dl div:last-child dd')?.textContent === '0'", 'New campaign resolves first');
  analyticsState.heldCampaignId = undefined;
  await sleep(150);
  assert.deepEqual(await summary(), ['Layout B', '25-11-2026 · 10:30', '0']);
  assert.deepEqual((await values()).slice(0, 3), ['0', '0', '0']);
  await has(first, 'Layout B');
  state.snapshotStatus = 403; state.inactive = true; await reload(first); await has(first, 'Store Dashboard'); await tab('Utility Analysis'); await has(first, 'inactive');
  assert.equal(await first.evaluate("!!document.querySelector('.f11-dashboard')"), false);
  checks.push('403 STORE_INACTIVE uses centralized session termination and notice');
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS (controlled browser fixtures)', checks, interceptedApiCalls: calls.length, realBackendWrites: 0, artifacts }, null, 2));
} catch (error) {
  try { if (first) await capture(first, 'failure'); } catch { /* Browser may have exited. */ }
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, artifacts }, null, 2)); process.exitCode = 1;
} finally {
  closing = true;
  holdHistoricalReport = false;
  holdSevenDays = false;
  state.holdLogout = false; state.holdRefresh = false;state.holdDashboard=false;
  if (browser) { try { await browser.call('Browser.close'); } catch { /* Already closed. */ } browser.ws.close(); }
  pages.forEach(page => page.ws.close());
  if (chrome.exitCode === null) await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-session-browser-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* Only this test's temporary profile. */ }
  }
}
