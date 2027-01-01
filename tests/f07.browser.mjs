// Controlled fixtures: every /api request is intercepted; no real Backend writes.
// Start Vite first. Optional F07_TEST_ORIGIN / F07_TEST_CHROME overrides.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin = process.env.F07_TEST_ORIGIN || 'http://localhost:3000';
const chromePath = process.env.F07_TEST_CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const artifacts = mkdtempSync(join(tmpdir(), 'paspm-f07-browser-'));
const chrome = spawn(chromePath, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + artifacts, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws, serial = 0, interceptedDrag;
const pending = new Map(), errors = [], calls = [], unexpected = [], checks = [];
let role = 'MERCHANDISER', conflict = false, invalidSave = false, emptyRecommendations = false, noAnalyses = false, noTransactions = false, rejectCreate = false, createError = null;
const reports = [], rejections = [];
let operationalCampaign = null;
let retiredRows = [];
const retiredMessage = 'Remove the Stock Priority products from the draft. Use Promotion for discounted products.';
const promotions = new Map();
let nextPromotionId = 1, requireBelowCost = false, invalidPromotion = false;
let rejectConflict = false, rejectUnsellable = false;
let nextPlacementId = 1000;
const names = ['Sữa tươi nguyên chất', 'Cà phê rang xay', 'Trà xanh thanh mát', 'Bánh quy bơ', 'Mật ong hoa nhãn', 'Gạo thơm', 'Dầu ăn thực vật', 'Nước cam tươi', 'Sữa chua', 'Ngũ cốc'];
const product = id => ({ id, sku: 'SKU-' + id, name: names[id - 1] || 'Product ' + id,
  status: 'ACTIVE', sellingPrice: 10000, costPrice: 5000, imageUrl: id === 10 ? null : origin + '/images/customer-home/fresh/milk.webp' });
const options = [
  { recommendationId: 101, type: 'BUNDLE', productIds: [1, 2] },
  { recommendationId: 102, type: 'CROSS_SELL', productIds: [3, 4] },
  { recommendationId: 103, type: 'BANNER', productIds: [5] },
  { recommendationId: 104, type: 'FBT', productIds: [6, 7] },
  { recommendationId: 105, type: 'BUNDLE', productIds: [1, 8] },
  { recommendationId: 106, type: 'BUNDLE', productIds: [9, 10] }
].map(option => ({ ...option, snapshotId: 1, utility: 52000, version: 1 }));
// Fixture Analyses (GET /api/layouts/analyses): #42 is the campaign's, #43 has no approved recommendation, #44 uses snapshot 2.
const analysisSummary = (miningRunId, snapshotId, rangeStart, rangeEnd) => ({ miningRunId, requestId: miningRunId + 100, snapshotId, minUtilMode: 'PERCENTAGE', minUtilValue: 0.5, completedAt: '2026-11-21T03:00:00Z', snapshotRangeStart: rangeStart, snapshotRangeEnd: rangeEnd });
const analyses = [
  { ...analysisSummary(44, 2, '2026-11-11', '2026-11-20'), approvedRecommendationCount: 2 },
  { ...analysisSummary(43, 1, '2026-11-01', '2026-11-10'), approvedRecommendationCount: 0 },
  { ...analysisSummary(42, 1, '2026-11-01', '2026-11-10'), approvedRecommendationCount: 6 },
];
const campaign = { campaignId: 1, snapshotId: 1, miningRunId: 42, analysis: analysisSummary(42, 1, '2026-11-01', '2026-11-10'), name: 'Weekend essentials', status: 'DRAFT', version: 1, layoutAId: 1, layoutBId: 2, selectedLayoutId: null, decision: null, decisionReportId: null, reportIds: [], createdAt: '2026-11-01T00:00:00Z' };
const placement = (id, option = null, index = 0) => ({ productId: id, productName: product(id).name, sku: product(id).sku, recommendationId: option?.recommendationId ?? null, sourceRecommendationId: option?.recommendationId ?? null, recommendationType: option?.type ?? null, zone: option?.type ?? 'BASELINE', blockNo: index + 1, position: index + 1, snapshotWeightedUtility: 18000, valid: true, validationErrors: [] });
const a = { layoutId: 1, campaignId: 1, snapshotId: 1, role: 'A', name: 'A Baseline', status: 'READY', version: 1, valid: true, validationErrors: [], placements: Array.from({ length: 10 }, (_, i) => placement(i + 1, null, i)), weightedUtilityScore: 180000, priorityCoverage: 0.4, priorityCoverageDenominator: 10, equalSizeBaselineScore: null, equalSizeProductCount: null };
const b = { ...a, layoutId: 2, role: 'B', name: 'B Recommendations', status: 'DRAFT', valid: false, placements: [], weightedUtilityScore: 0, priorityCoverage: null, priorityCoverageDenominator: 0, equalSizeBaselineScore: 0, equalSizeProductCount: 0, validationErrors: ['Layout B requires at least one valid block'] };
const page = items => ({ items, page: 0, pageSize: 100, totalElements: items.length });
const policy = { utilityScoreLabel: 'Weighted utility (snapshot)', utilityScoreDefinition: 'Frozen snapshot utility', capacityPolicy: 'UNCONFIGURED_LIMITS_ARE_UNBOUNDED', zones: [
  { zone: 'BASELINE', recommendationType: null, maxBlocks: 35, maxProducts: 35 },
  ...['BANNER', 'BUNDLE', 'CROSS_SELL', 'FBT'].map(type => ({ zone: type, recommendationType: type, maxBlocks: type === 'BUNDLE' ? 2 : 3, maxProducts: type === 'BANNER' ? 3 : 8 }))
] };
const call = (method, params = {}) => new Promise((resolve, reject) => { const id = ++serial; const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000); pending.set(id, { resolve: result => { clearTimeout(timer); resolve(result); }, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expression) { const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text); return result.result?.value; }
async function until(expression, label = expression) { for (let i = 0; i < 150; i++) { if (await evaluate(expression)) return; await sleep(80); } throw new Error('UI timeout: ' + label); }
async function click(label) { const expr = '[...document.querySelectorAll("button")].find(b=>b.getClientRects().length&&!b.disabled&&(b.getAttribute("aria-label")===' + JSON.stringify(label) + '||b.textContent.trim()===' + JSON.stringify(label) + '))'; await until('(()=>{const button=' + expr + ';if(!button)return false;button.click();return true;})()', 'Click ' + label); }
async function removeProduct(id) {
  await evaluate(`document.querySelector('summary[aria-label="Actions for product ${id}"]').click()`);
  await click(`Remove product ${id}`);
}
async function go(path) { await call('Page.navigate', { url: origin + path }); await sleep(500); }
async function capture(name) { const shot = await call('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64')); }
async function dragProductBelow(sourceId, targetId) {
  const { start, end } = await evaluate(`(() => {
    const row = id => document.querySelector('[aria-label="Remove product ' + id + '"]').closest('[data-placement-id]');
    const source = row(${sourceId});
    source.scrollIntoView({ block: 'center' });
    const label = source.querySelector('.f07-product strong').getBoundingClientRect();
    const target = row(${targetId}).getBoundingClientRect();
    const start = { x: label.left + 12, y: (label.top + label.bottom) / 2 };
    if (!source.contains(document.elementFromPoint(start.x, start.y))) throw new Error('The product row is covered at the drag start');
    return { start,
      end: { x: target.right - 80, y: target.bottom - 4 } };
  })()`);
  interceptedDrag = undefined;
  await call('Input.setInterceptDrags', { enabled: true });
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...start });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...start });
  for (const distance of [8, 16, 24]) {
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', button: 'left', buttons: 1, x: start.x + distance, y: start.y });
    if (interceptedDrag) break;
  }
  for (let i = 0; i < 30 && !interceptedDrag; i++) await sleep(40);
  assert.ok(interceptedDrag, 'Dragging the product name starts a native row drag');
  const drag = type => call('Input.dispatchDragEvent', { type, ...end, data: interceptedDrag });
  await drag('dragEnter');
  await drag('dragOver');
  await until(`document.querySelector('[aria-label="Remove product ${targetId}"]').closest('[data-placement-id]').dataset.dropSide === 'after'`);
  await drag('drop');
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...end });
  await call('Input.setInterceptDrags', { enabled: false });
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname;
  const respond = async (method, options) => {
    try {
      await call(method, { requestId, ...options });
    } catch (error) {
      // Chrome can release a read's interception when navigation or AbortController cancels it.
      if (request.method !== 'GET' || error.message !== 'Invalid InterceptionId.') throw error;
    }
  };
  if (!path.startsWith('/api/')) return respond(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest',
    url.origin === origin ? {} : { errorReason: 'BlockedByClient' });
  calls.push({ path, query: url.search.slice(1), method: request.method, body: request.postData });
  let body, code = 200;
  const headers = [{ name: 'Content-Type', value: 'application/json' }];
  if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 };
  else if (['/api/auth/login', '/api/auth/refresh'].includes(path)) { body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' }; headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Strict' }); }
  else if (path === '/api/auth/me') body = { userId: 12, name: 'Layout Designer', email: 'fixture@example.invalid', roleCode: role, storeId: 1, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/utility/config') body = { config: { alpha: 0.5, beta: 0.5, lambda: 0, salesWindowDays: 30, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaPolicy: { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaValid: true };
  else if (/^\/api\/products\/\d+$/.test(path)) body = product(Number(path.split('/').at(-1)));
  else if (path === '/api/storefront/stores') body = [];
  else if (/^\/api\/layouts\/\d+\/priority-suggestions$/.test(path)) {
    body = { policyVersion: 'fixture', referenceDate: '2026-12-24', expiry: [], seasonal: [] };
  }
  else if (path === '/api/products') {
    const search = url.searchParams.get('search');
    const id = url.searchParams.get('page') === '1' ? 20 : 19;
    body = { content: [product(search ? 19 : id)], totalPages: search ? 1 : 2 };
  }
  else if (path === '/api/campaigns/1/promotions/validation') {
    assert.ok(['1', '2'].includes(url.searchParams.get('layoutId')));
    body = invalidPromotion ? { valid: false, errors: ['Promotion periods overlap.'] } : { valid: true, errors: [] };
  }
  else if (path === '/api/campaigns/1/promotions' && request.method === 'GET') body = [...promotions.values()];
  else if (path === '/api/campaigns/1/promotions' && request.method === 'POST') {
    assert.equal(role, 'MERCHANDISER');
    const value = JSON.parse(request.postData);
    assert.deepEqual([value.layoutId, value.productId, value.blockNo], value.type === 'BUNDLE' ? [2, null, 1] : [2, 19, 1]);
    assert.equal(value.startsAt, promotions.size ? '2027-01-03T01:00:00.000Z' : '2027-01-01T01:00:00.000Z',
      '08:00 Vietnam time is sent as UTC');
    code = 201;
    body = { ...value, promotionId: nextPromotionId++, version: 1, activatedAt: null, referencePrice: null, finalPrice: null, approvedBy: null };
    promotions.set(body.promotionId, body);
  }
  else if (/^\/api\/campaigns\/1\/promotions\/\d+$/.test(path)) {
    const id = Number(path.split('/').at(-1));
    let promotion = promotions.get(id);
    assert.ok(promotion, 'A saved offer exists at its own ID');
    if (request.method === 'PUT') {
      const value = JSON.parse(request.postData);
      assert.equal(value.expectedVersion, promotion.version);
      promotion = { ...promotion, ...value, version: promotion.version + 1 };
      promotions.set(id, promotion);
    }
    if (request.method === 'DELETE') { promotions.delete(id); code = 204; }
    body = promotion;
  }
  else if (path === '/api/layouts/policy') body = policy;
  else if (path === '/api/campaigns/1') body = campaign;
  else if (path === '/api/campaigns/priority' && request.method === 'POST') {
    const value = JSON.parse(request.postData);
    assert.deepEqual(value, { name: 'Fresh this week', source: 'OPERATIONAL', priorityMode: 'COMBINED' });
    operationalCampaign = { ...campaign, ...value, campaignId: 2, layoutAId: 3, status: 'DRAFT', layoutBId: null,
      selectedLayoutId: null, snapshotId: null, miningRunId: null, analysis: null, decision: null };
    code = 201;
    body = operationalCampaign;
  }
  else if (path === '/api/campaigns' && request.method === 'POST') {
    const value = JSON.parse(request.postData);
    assert.deepEqual(Object.keys(value).sort(), ['miningRunId', 'name', 'recommendationIds'], 'create sends miningRunId, never snapshotId');
    if (rejectCreate) { code = 400; body = { error: 'A campaign requires a nonempty READY utility snapshot' }; }
    else if (createError) { code = createError.status; body = { error: 'Fixture backend text', ...(createError.code ? { code: createError.code } : {}) }; }
    else { code = 201; body = campaign; }
  }
  else if (path === '/api/campaigns/2') body = operationalCampaign;
  else if (['/api/campaigns/2/promotions', '/api/campaigns/2/rejections'].includes(path)) body = [];
  else if (path === '/api/layouts/3') body = { ...a, layoutId: 3, campaignId: 2, snapshotId: null,
    placements: retiredRows, validationErrors: retiredRows.length ? [retiredMessage] : [], valid: false, status: 'DRAFT' };
  else if (path === '/api/layouts/analyses') body = page(noAnalyses ? [] : analyses);
  else if (path === '/api/campaigns') body = page((operationalCampaign ? [operationalCampaign, campaign] : [campaign])
    .sort((first, second) => second.createdAt.localeCompare(first.createdAt) || second.campaignId - first.campaignId));
  else if (path === '/api/transactions') body = { content: noTransactions ? [] : [{ transactionId: 1 }], page: 0, pageSize: 1, totalElements: noTransactions ? 0 : 5 };
  else if (path === '/api/mining/snapshots') body = page([{ snapshotId: 1, status: 'READY', rangeStart: '2026-11-01', rangeEnd: '2026-11-10', asOfDate: '2026-11-10' }, { snapshotId: 2, status: 'READY', rangeStart: '2026-11-11', rangeEnd: '2026-11-20', asOfDate: '2026-11-20' }]);
  else if (path === '/api/layouts/products') {
    assert.equal(url.searchParams.get('snapshotId'), '1');
    assert.equal(url.searchParams.get('pageSize'), '20');
    const q = url.searchParams.get('q') || '';
    const items = Array.from({ length: 12 }, (_, index) => product(index + 1))
      .filter(item => (item.name + item.sku).toLowerCase().includes(q.toLowerCase()))
      .map(item => ({ productId: item.id, sku: item.sku, productName: item.name, productStatus: 'ACTIVE',
        deleted: false, sellableQuantity: item.id === 12 ? 0 : 4, snapshotWeightedUtility: 18000,
        eligible: item.id !== 12, validationErrors: item.id === 12 ? ['Out of stock'] : [] }));
    body = { ...page(items), pageSize: 20 };
  }
  else if (path === '/api/layouts/recommendations') {
    assert.ok(url.searchParams.has('miningRunId') !== url.searchParams.has('snapshotId'), 'options are scoped by an Analysis or, for a legacy campaign, a snapshot');
    body = page(emptyRecommendations ? [] : options);
  }
  else if (path === '/api/layouts/1') body = a;
  else if (path === '/api/layouts/2' || path === '/api/layouts/2/preview') body = b;
  else if (path === '/api/layouts/2/placements') {
    const value = JSON.parse(request.postData);
    assert.deepEqual(Object.keys(value).sort(), ['expectedVersion', 'placements']);
    for (const row of value.placements) {
      assert.deepEqual(Object.keys(row).sort(), ['blockNo', ...(row.placementId === undefined ? [] : ['placementId']), 'position', 'productId', 'sourceRecommendationId', 'zone']);
      assert.ok(row.blockNo > 0 && row.position > 0);
    }
    if (invalidSave) { invalidSave = false; code = 400; body = { error: 'Fixture validation rejected the placement' }; }
    else if (rejectUnsellable) {
      rejectUnsellable = false; code = 409; body = { error: 'Product is not currently sellable' };
    } else if (conflict || value.expectedVersion !== b.version) {
      if (conflict) b.version++;
      conflict = false; code = 409; body = { error: 'Layout version is stale' };
    } else {
      b.version++; b.status = 'DRAFT';
      b.placements = value.placements.map(row => ({ ...placement(row.productId, options.find(item => item.recommendationId === row.sourceRecommendationId)), ...row, placementId: row.placementId ?? nextPlacementId++ }));
      const bundleBlocks = new Map();
      b.placements.filter(row => row.zone === 'BUNDLE').forEach(row =>
        bundleBlocks.set(row.blockNo, new Set([...(bundleBlocks.get(row.blockNo) || []), row.productId])));
      b.validationErrors = [...bundleBlocks].filter(([, ids]) => ids.size < 2)
        .map(([blockNo]) => `BUNDLE block ${blockNo}: A bundle must contain at least two different products.`);
      b.placementCount = b.placements.length;
      b.distinctProductCount = new Set(b.placements.map(row => row.productId)).size;
      b.valid = b.placementCount > 0 && b.validationErrors.length === 0; b.weightedUtilityScore = b.distinctProductCount * 18000;
      b.equalSizeProductCount = b.distinctProductCount; b.equalSizeBaselineScore = b.distinctProductCount * 17000;
      b.priorityCoverage = 0; b.priorityCoverageDenominator = b.distinctProductCount;
      campaign.version++; campaign.decision = null; body = b;
    }
  } else if (path === '/api/layouts/2/ready') { assert.equal(JSON.parse(request.postData).expectedVersion, b.version); b.status = 'READY'; body = b; }
  else if (path === '/api/campaigns/1/reports') body = page(reports);
  else if (path === '/api/campaigns/1/simulations') {
    const value = JSON.parse(request.postData);
    assert.equal(value.expectedCampaignVersion, campaign.version); assert.equal(value.expectedLayoutBVersion, b.version);
    body = { reportId: 1, campaignId: 1, snapshotId: 1, miningRunId: campaign.miningRunId, createdBy: 12, sourceNamespace: 'F04_DATABASE_V1', createdAt: '2026-11-25T00:00:00Z', rangeStart: value.rangeStart, rangeEnd: value.rangeEnd, datasetHash: 'fixture-dataset-hash', evaluationCount: 20, simulated: true, algorithmVersion: 'OFFLINE_REPLAY_V4', assumptions: { comparisonMode: 'EQUAL_SIZE_TOP_N_OF_A', comparedProductCountN: b.distinctProductCount, layoutBPlacementCount: b.placementCount, layoutBDistinctProductCount: b.distinctProductCount }, layouts: [a, b].map(layout => ({ layoutId: layout.layoutId, role: layout.role, layoutVersion: layout.version, hitRate: { numerator: 10, denominator: 20, rate: 0.5 }, capturedUtility: { numerator: 200, denominator: 400, rate: 0.5 }, bundleConversion: { numerator: 0, denominator: 20, rate: 0 }, priorityCoverage: 0, priorityCoverageDenominator: b.distinctProductCount })) };
    reports.push(body);
  }
  else if (path === '/api/campaigns/1/decision') { const value = JSON.parse(request.postData); assert.equal(value.expectedVersion, campaign.version); assert.equal(value.reportId, 1); campaign.decision = value.decision; campaign.selectedLayoutId = value.decision === 'KEEP_A' ? 1 : 2; campaign.version++; body = campaign; }
  else if (path === '/api/campaigns/1/publish') { assert.equal(JSON.parse(request.postData).expectedVersion, campaign.version); campaign.status = 'PUBLISHED'; campaign.unresolvedRejection = null; campaign.version++; body = campaign; }
  else if (path === '/api/campaigns/1/rejections') body = rejections;
  else if (path === '/api/campaigns/1/reject') {
    assert.equal(role, 'STORE_ADMIN');
    assert.equal(campaign.status, 'PUBLISHED');
    const value = JSON.parse(request.postData);
    assert.deepEqual(Object.keys(value).sort(), ['expectedVersion', 'feedback']);
    assert.equal(value.expectedVersion, campaign.version);
    if (rejectConflict) {
      rejectConflict = false;
      campaign.version++;
      code = 409;
      body = { error: 'Campaign version is stale' };
    } else {
      assert.ok(value.feedback.length >= 5 && value.feedback.length <= 1000);
      assert.equal(value.feedback, value.feedback.trim());
      rejections.unshift({ historyId: rejections.length + 1, campaignId: campaign.campaignId, campaignVersion: campaign.version, layoutId: campaign.selectedLayoutId,
        layoutVersion: (campaign.selectedLayoutId === a.layoutId ? a : b).version, actorId: 12,
        actorRole: 'STORE_ADMIN', feedback: value.feedback, previousStatus: 'PUBLISHED', newStatus: 'DRAFT',
        occurredAt: '2026-12-04T06:00:00Z' });
      campaign.unresolvedRejection = rejections[0];
      campaign.version++; campaign.status = 'DRAFT'; campaign.selectedLayoutId = null;
      campaign.decision = null; campaign.decisionReportId = null; body = campaign;
    }
  }
  else if (path === '/api/campaigns/1/activate') {
    assert.equal(role, 'STORE_ADMIN');
    const value = JSON.parse(request.postData);
    assert.equal(value.expectedVersion, campaign.version);
    if (requireBelowCost && !value.confirmBelowCost) {
      code = 409; body = { code: 'PROMOTION_BELOW_COST', error: 'Store Admin confirmation is required' };
    } else { campaign.status = 'ACTIVE'; campaign.version++; body = campaign; }
  }
  else if (path === '/api/campaigns/1/rollback') { assert.equal(role, 'STORE_ADMIN'); campaign.status = 'ENDED'; campaign.version++; body = { defaultLayout: true, campaign: null, layout: null }; }
  else if (path === '/api/storefront/active-layout') body = { defaultLayout: true, campaign: null, layout: null };
  else if (path === '/api/mining/requests') body = { items: [], page: 0, pageSize: 20, totalElements: 0 };
  else if (path === '/api/recommendations/expiry-push') body = { items: [], page: 0, pageSize: 1, totalElements: 0, asOfDate: '2026-11-30' };
  else if (/^\/api\/products\/\d+$/.test(path)) body = product(Number(path.split('/').at(-1)));
  else { unexpected.push(path); code = 599; body = { error: 'Unconfigured fixture endpoint' }; }
  return respond('Fetch.fulfillRequest', { responseCode: code, responseHeaders: headers, body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

try {
  for (let i = 0; i < 100 && !existsSync(join(artifacts, 'DevToolsActivePort')); i++) await sleep(100);
  const port = readFileSync(join(artifacts, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  const target = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(tab => tab.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.method === 'Input.dragIntercepted') interceptedDrag = data.params.data;
  });
  ws.addEventListener('message', event => { const data = JSON.parse(event.data); if (data.id) { const promise = pending.get(data.id); pending.delete(data.id); if (promise) data.error ? promise.reject(data.error) : promise.resolve(data.result); } else if (data.method === 'Fetch.requestPaused') void fixture(data.params).catch(error => errors.push(error.message)); else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text); else if (data.method === 'Page.javascriptDialogOpening') void call('Page.handleJavaScriptDialog', { accept: true }); });
  await call('Runtime.enable'); await call('Page.enable'); await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await go('/login');
  const service = "(await import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name)).authService";
  await until("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')");
  assert.equal(await evaluate('(async()=> (await ' + service + ".login({email:'fixture@example.invalid',password:'fixture'})).success)()"), true);
  await go('/layouts-campaigns?snapshotId=2&miningRunId=44');
  await until("document.body.innerText.includes('The selected recommendations use Analysis #44. This campaign uses Analysis #42.')", 'Analysis mismatch guidance');
  await until("document.querySelector('[data-campaign-source]')?.textContent.startsWith('Analysis #42 · completed ')", 'campaign shows its Analysis source');
  const selectorHeight = await evaluate("document.querySelector('.f07-campaign-selector').offsetHeight");
  await click('More actions');
  await until("document.querySelector('#f07-campaign-actions')?.textContent.includes('Refresh campaign')");
  assert.equal(await evaluate("document.querySelector('.f07-campaign-selector').offsetHeight"), selectorHeight);
  await capture('campaign-actions-menu');
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), 'More actions');
  await click('More actions');
  await evaluate("document.querySelector('.f07-page-heading').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
  await until("!document.querySelector('#f07-campaign-actions')");
  await click('Details');
  await until("document.querySelector('dialog[open] [data-campaign-source]')?.textContent.includes('Analysis #42')");
  assert.equal(await evaluate("document.querySelector('.f07-campaign-selector').offsetHeight"), selectorHeight);
  await capture('campaign-details-panel');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate("Math.abs(document.querySelector('.f07-campaign-details-dialog').getBoundingClientRect().bottom - innerHeight) <= 1"), true);
  await capture('campaign-details-mobile');
  await click('Close campaign details');
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });

  assert.equal(await evaluate('document.querySelector(".f07-source-link")?.tagName'), 'BUTTON', 'Back navigation stays inside the current signed-in app');
  await click('New campaign');
  await until('document.querySelector("dialog select[aria-label=Analysis]")?.value === "44"', 'F07 preselects the F06 Analysis');
  const pickerRows = await evaluate('[...document.querySelectorAll("dialog select[aria-label=Analysis] option")].filter(o=>o.value).map(o=>({value:o.value,disabled:o.disabled,text:o.textContent}))');
  assert.deepEqual(pickerRows.map(row => [row.value, row.disabled]), [['44', false], ['43', true], ['42', false]], 'an Analysis without approved recommendations is disabled');
  assert.match(pickerRows[2].text, /^Analysis #42 · Snapshot 01\/11\/2026 – 10\/11\/2026 · minUtil 0\.5% · completed .+ · 6 approved recommendations$/);
  assert.match(pickerRows[1].text, /no approved recommendations$/);
  await until("document.querySelector('dialog').innerText.includes('recommended product groups will be added to Layout B')", 'recommendations of the Analysis loaded');
  assert.equal(await evaluate("document.querySelector('dialog .f07-create-source')?.getAttribute('role')"), 'status');
  assert.ok(calls.some(c => c.path === '/api/layouts/recommendations' && c.query === 'miningRunId=44&page=0&pageSize=100'), 'create options are loaded by miningRunId');
  await click('Cancel');
  checks.push('F06 to F07 link carries the run: the Analysis picker preselects it (rows show snapshot range, minUtil, completed time, approved count; 0 approved disabled); mismatch is visible');
  await go('/layouts-campaigns');
  await until("!!document.querySelector('.f07-designer')", 'layout loaded before back navigation');
  const sourceHeading = "document.querySelector('.f07-flow h2')?.textContent";
  await until(`/^\\d+ approved groups$/.test(${sourceHeading})`, 'F06 source groups are loaded');
  assert.match(await evaluate(sourceHeading), /^\d+ approved groups$/, 'F06 source is concise');
  const navigationEntry = await evaluate('performance.getEntriesByType("navigation")[0].name');
  await click('← Recommendations');
  await until('location.pathname==="/recommendations"', 'back to F06 without page reload');
  assert.equal(await evaluate('performance.getEntriesByType("navigation")[0].name'), navigationEntry, 'Back uses SPA navigation');
  assert.equal(await evaluate('document.querySelector("#identifier")===null'), true, 'Merchandiser stays signed in');
  await evaluate('history.back()');
  await until("location.pathname==='/layouts-campaigns'&&!!document.querySelector('.f07-designer')", 'return to F07');
  checks.push('F07 back to F06 keeps the Merchandiser session and browser history');
  await click('Fill Layout B');
  await until('document.body.innerText.includes("approved recommendation groups were added")', 'automatic F06 fill saved');
  assert.deepEqual([...new Set(b.placements.map(row => row.sourceRecommendationId))], [101, 102, 103, 104, 105]);
  assert.equal(b.placements.length, 9);
  const fillWrite = calls.filter(item => item.path.endsWith('/placements')).at(-1);
  assert.equal(JSON.parse(fillWrite.body).expectedVersion, 1, 'the first save (the automatic fill) sends the version read from the Backend');
  checks.push('empty Layout B fills and saves approved F06 groups within zone limits');
  // Back to the initial empty draft of the fixture (same values as the declaration of b), but keep the version the fill returned.
  b.placements = []; b.valid = false; b.validationErrors = ['Layout B requires at least one valid block']; b.weightedUtilityScore = 0; b.priorityCoverage = null; b.priorityCoverageDenominator = 0;
  await go('/layouts-campaigns');
  await until("Boolean(document.querySelector('[aria-label=\"Add recommendation 101\"]'))");
  await until("Boolean(document.querySelector('[aria-label=\"Add manual product 11\"]'))");
  await until("document.querySelector('.f07-board-heading p')?.textContent.includes('0 products')");
  await click('Choose products for Featured products');
  await until("document.activeElement.getAttribute('aria-label') === 'Search snapshot products'");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Manual product zone\"]').value"), 'BANNER');
  await click('Add recommendation 101');
  await until(`document.querySelector('.f07-library .f07-duplicate-tag[href="#f07-layout-b-BUNDLE-1"]')?.textContent.includes('Already in Block 1')`);
  await click('Add recommendation 101');
  await until("document.body.innerText.includes('Group already in Block 1.')");
  assert.equal(await evaluate(`document.querySelectorAll('[aria-label="Remove product 1"]').length`), 1);
  checks.push('duplicate recommendation insertion shows conflicting BUNDLE block without inserting a duplicate');
  await click('Add recommendation 105');
  await until(`document.querySelectorAll('[aria-label="Remove product 1"]').length === 2`);
  const repeated = await evaluate(`[...document.querySelectorAll('[aria-label="Remove product 1"]')]
    .map(button => button.closest('[data-placement-id]').dataset.placementId)`);
  assert.notEqual(repeated[0], repeated[1]);
  await until(`(() => {
    const row = document.querySelector('[data-placement-id="${repeated[1]}"]');
    const button = row?.querySelector('[aria-label="Remove product 1"]');
    if (!button) return false;
    row.querySelector('summary').click();
    button.click();
    return true;
  })()`);
  assert.equal(await evaluate(`document.querySelectorAll('[aria-label="Remove product 1"]').length`), 1);
  await removeProduct(8);
  checks.push('the same product can be placed in two BUNDLE blocks and removing one occurrence keeps the other');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Add product 8 from recommendation 105\"]').disabled"), false);
  await removeProduct(2);
  await click('Add recommendation 102'); await click('Add recommendation 103'); await click('Add recommendation 104'); await click('Add recommendation 106');
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Move product 9 up\"]')"), false);
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Block for product 9\"]').getClientRects().length"), 0, 'Repeated destination labels stay hidden');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Remove product 9\"]').getClientRects().length"), 0, 'The remove action is hidden until the menu opens');
  assert.match(await evaluate("document.querySelector('.f07-bundle-zone .f07-block-heading strong')?.textContent"), /^Bundle /);
  await evaluate("document.querySelector('[aria-label=\"Actions for product 9\"]').click()");
  assert.ok(await evaluate("document.querySelector('[aria-label=\"Block for product 9\"]').getClientRects().length"));
  await evaluate("document.querySelector('[aria-label=\"Actions for product 9\"]').click()");
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Remove product 9\"]').closest('[data-placement-id]').draggable"), true);
  await dragProductBelow(9, 1);
  await until(`!!document.querySelector('#f07-layout-b-BUNDLE-1 [aria-label="Remove product 9"]')`);
  await dragProductBelow(9, 10);
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const menuPoint = await evaluate(`(() => {
    const button = document.querySelector('summary[aria-label="Actions for product 9"]');
    button.scrollIntoView({ block: 'center' });
    const bounds = button.getBoundingClientRect();
    return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
  })()`);
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [menuPoint] });
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await until(`!!document.querySelector('[aria-label="Position for product 9"]').getClientRects().length`);
  await evaluate(`(() => {
    const position = document.querySelector('[aria-label="Position for product 9"]');
    if (!position.getClientRects().length) throw new Error('The reorder control must be visible on mobile');
    position.value = '0';
    position.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  assert.equal(await evaluate(`document.querySelector('#f07-layout-b-BUNDLE-2 .f07-placement [aria-label="Remove product 9"]')
    .closest('.f07-placement') === document.querySelector('#f07-layout-b-BUNDLE-2 .f07-placement')`), true, 'The position picker reorders the group');
  await capture('layout-position-mobile');
  await call('Emulation.setTouchEmulationEnabled', { enabled: false });
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await dragProductBelow(9, 10);
  await until(`(() => {
    const row9 = document.querySelector('[aria-label="Remove product 9"]').closest('[data-placement-id]');
    const row10 = document.querySelector('[aria-label="Remove product 10"]').closest('[data-placement-id]');
    return row9.previousElementSibling === row10;
  })()`);
  checks.push('Bundle cards group product actions and drag-and-drop reorders saved product positions');

  assert.equal(await evaluate("document.querySelector('[aria-label=\"Add manual product 12\"]').disabled"), true);
  const select = async (label, value) => evaluate(`(()=>{const select=document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]');select.value=${JSON.stringify(value)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await select('Manual product zone', 'BANNER');
  await click('Add manual product 11');
  await until(`document.querySelector('.f07-zone .f07-product img')?.naturalWidth > 0`, 'layout product image decoded');
  await until(`document.querySelector('.f07-library-products .f07-product img')?.naturalWidth > 0`, 'F06 library product image decoded');
  assert.ok(calls.some(c => c.path === '/api/products/1'), 'Images come from the authorized Product API');
  checks.push('F06 source library and F07 placements share real Product images; missing images keep a fallback');
  await capture('f07-draft-desktop');
  const editorIsSideBySide = "(document.querySelector('.f07-library').getBoundingClientRect().right <= document.querySelector('.f07-board').getBoundingClientRect().left)";
  assert.equal(await evaluate(editorIsSideBySide), true, 'Desktop product library sits beside the layout canvas');
  await call('Emulation.setDeviceMetricsOverride', { width: 960, height: 1100, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate("document.querySelector('.f07-library').getBoundingClientRect().bottom <= document.querySelector('.f07-board').getBoundingClientRect().top"), true,
    'Editor stacks when the sidebar leaves too little room for two columns');
  assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth + 2'), false, 'No tablet page overflow');
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  checks.push('Desktop columns collapse within the available tablet content width');
  const manualVersion = b.version;
  await click('Save Layout B'); await until("document.body.innerText.includes('Layout B saved.')");
  const writes = () => calls.filter(item => item.path.endsWith('/placements'));
  const first = JSON.parse(writes().at(-1).body);
  assert.equal(first.expectedVersion, manualVersion);
  assert.equal(manualVersion, 2, 'the manual save follows the automatic fill save and carries the version it returned');
  assert.deepEqual(first.placements.find(row => row.productId === 1), { productId: 1, zone: 'BUNDLE', blockNo: 1, position: 1, sourceRecommendationId: 101 });
  assert.deepEqual(first.placements.find(row => row.productId === 11), { productId: 11, zone: 'BANNER', blockNo: 2, position: 2, sourceRecommendationId: null });
  assert.ok(!first.placements.some(row => row.productId === 2), 'removed recommendation member is not recreated');
  assert.ok(first.placements.find(row => row.productId === 9).position > first.placements.find(row => row.productId === 10).position);
  await click('Check layout');
  await until("document.querySelector('.f07-toast [role=alert]')?.textContent.includes('Layout check found issues.')");
  await until("document.body.innerText.includes('BUNDLE block 1: A bundle must contain at least two different products.')");
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Mark ready').disabled"), true);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Continue to campaign')"), false);
  assert.equal(await evaluate("document.querySelector('.f07-block-meta .f07-block-warning')?.textContent"), 'Add at least one more product');
  assert.equal(await evaluate(`(() => {
    const invalid = document.querySelector('#f07-layout-b-BUNDLE-1');
    const style = getComputedStyle(invalid);
    return invalid.classList.contains('is-invalid') && style.outlineStyle === 'solid'
      && style.borderTopColor === style.outlineColor;
  })()`), true, 'The bundle with a validation error has a visible outline');
  const dragRecommendationProduct = (from, to) => dispatch => evaluate(`(() => {
    const item = document.querySelector(${JSON.stringify(from)}).parentElement;
    const block = document.querySelector(${JSON.stringify(to)});
    const dataTransfer = new DataTransfer();
    ( ${JSON.stringify(dispatch)} === 'dragstart' ? item : block )
      .dispatchEvent(new DragEvent(${JSON.stringify(dispatch)}, {bubbles:true, dataTransfer}));
  })()`);
  const restoreBundle = dragRecommendationProduct('[aria-label="Add product 2 from recommendation 101"]', '[aria-label="BUNDLE zone"] .f07-canvas-block');
  await restoreBundle('dragstart'); await restoreBundle('drop');
  await until("Boolean(document.querySelector('[aria-label=\"Remove product 2\"]'))");
  await click('Save Layout B'); await until("document.body.innerText.includes('Layout B saved.')");
  assert.equal(b.placements.find(row => row.productId === 2).blockNo, 1);
  const readyCallsBeforeCheck = calls.filter(item => item.path.endsWith('/ready')).length;
  await click('Check layout');
  await until("document.querySelector('.f07-toast')?.textContent.includes('No issues found. You can mark this layout ready.')");
  assert.equal(b.status, 'DRAFT', 'Checking the saved layout leaves it in Draft');
  assert.equal(calls.filter(item => item.path.endsWith('/ready')).length, readyCallsBeforeCheck);
  await click('Mark ready'); await until("document.body.innerText.includes('Layout B is ready for')");
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Continue to campaign').disabled"), false);
  checks.push('per-product save, sourced and manual provenance, same-block duplicate prevention, individual reorder, preview and READY');
  await capture('f07-saved-desktop');
  assert.match(await evaluate("document.querySelector('.f07-board-heading p')?.textContent"), /products · Utility score/);
  await removeProduct(3); invalidSave = true; await click('Save Layout B');
  await until("document.body.innerText.includes('Unable to complete this action. Refresh to check the current state.')");
  assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Remove product 3\"]'))"), false, '400 preserves draft');
  const writesBeforeConflict = writes().length;
  conflict = true; await click('Save Layout B');
  await until(`document.querySelector('.f07-toast [role="alert"]')?.textContent.includes('Latest saved state loaded')`);
  await until("Boolean(document.querySelector('[aria-label=\"Remove product 3\"]'))");
  assert.equal(writes().length, writesBeforeConflict + 1, '409 must not replay writes');
  assert.equal(await evaluate(`[...document.querySelectorAll('.f07-alert')].some(node => node.textContent.includes('Latest saved state loaded'))`), false);
  await evaluate(`document.querySelector('.f07-toast button[aria-label="Dismiss notification"]').click()`);
  await until("!document.querySelector('.f07-toast')");
  checks.push('400 retains edits, 409 reloads current server state without retrying the write');
  await click('Layout A'); assert.equal(await evaluate("document.querySelector('[aria-label=\"Add recommendation 101\"]')===null||document.querySelector('[aria-label=\"Add recommendation 101\"]').disabled"), true);
  await capture('f07-baseline'); await click('Layout B');
  await click('Campaign & launch');
  await until("Boolean(document.querySelector('[aria-label=\"Evaluation start\"]'))", 'campaign evaluation form');
  assert.equal(await evaluate("document.querySelector('.f08-simulation-panel').open"), false, 'Sales comparison starts collapsed');
  await evaluate("document.querySelector('.f08-simulation-panel > summary').click()");
  await evaluate("(()=>{for(const [label,value] of [['Evaluation start','2026-11-11'],['Evaluation end','2026-11-20']]){const input=document.querySelector('[aria-label=\"'+label+'\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}})()");
  await click('Run offline simulation'); await until("document.body.innerText.includes('Offline simulation report saved')");
  const checkReportUtility = async () => {
    await until("document.querySelectorAll('.f07-report-layout').length === 2");
    const metrics = await evaluate(`[...document.querySelectorAll('.f07-report-layout')].map(card => Object.fromEntries(
      [...card.querySelectorAll('dt')].map(label => [label.textContent, label.nextElementSibling.textContent])))`);
    const score = value => new Intl.NumberFormat('en-GB').format(value);
    assert.deepEqual(metrics.map(item => item['Weighted utility (snapshot)']), [score(b.equalSizeBaselineScore), score(b.weightedUtilityScore)]);
    assert.deepEqual(metrics.map(item => item['Captured utility']), ['50%', '50%']);
    assert.equal(Number(metrics[1]['Placements']), b.placementCount);
    assert.equal(Number(metrics[1]['Distinct products']), b.distinctProductCount);
  };
  await checkReportUtility();
  await until(`(() => {
    const button = [...document.querySelectorAll('button.f07-layout-choice')]
      .find(choice => choice.querySelector('strong')?.textContent === 'Layout B');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`, 'Select Layout B'); await until("document.body.innerText.includes('Campaign decision saved')");
  await click('Publish campaign');
    await until("!!document.querySelector('dialog[open][aria-labelledby=f08-publish-title]')", 'publish confirmation opens');
    await click('Confirm publish');
    await until("document.body.innerText.includes('Campaign published')");
  await capture('f08-campaign'); await click('Layout design');
  checks.push('offline simulation, matching report decision and publishing use current versions');
  // Keep dates valid: empty date fields used to hide the missing campaign-state guard.
  const fillSimulationDates = async () => evaluate("(()=>{for(const [label,value] of [['Evaluation start','2026-11-11'],['Evaluation end','2026-11-20']]){const input=document.querySelector('[aria-label=\"'+label+'\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}})()");
  for (const status of ['PUBLISHED', 'ACTIVE', 'ENDED']) {
    campaign.status = status;
    await go('/layouts-campaigns');
    await until("document.querySelector('[aria-label^=BUNDLE] .f07-block-heading')?.innerText.includes('Recommended')");
    assert.equal(await evaluate("document.body.innerText.includes('Customer suggestions')"), false,
      'Merchandiser has no settings on ' + status);
    await click('Campaign & launch');
    if (status === 'ACTIVE' || status === 'PUBLISHED') {
      await until("document.body.innerText.includes('" + (status === 'ACTIVE' ? 'Live in your store' : 'Awaiting Store Admin approval') + "')");
      assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Evaluation start\"]'))"), false, 'An active campaign does not show the old simulation form');
      assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Saved simulation reports\"]'))"), true, 'Past analysis remains available');
      continue;
    }
    await fillSimulationDates();
    await until("document.querySelector('[aria-label=\"Evaluation end\"]').value==='2026-11-20'");
    assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Run offline simulation').disabled"), true, status + ' must disable simulation even with valid dates and READY layouts');
    const simulationsBefore = calls.filter(item => item.path.endsWith('/simulations')).length;
    await evaluate("document.querySelector('[aria-label=\"Evaluation start\"]').form.requestSubmit()");
    await sleep(120);
    assert.equal(calls.filter(item => item.path.endsWith('/simulations')).length, simulationsBefore, status + ' form submission must not send an API request');
    assert.equal(await evaluate("Boolean(document.querySelector('[aria-label=\"Saved simulation reports\"]'))"), true, 'Historical reports remain readable');
  }
  checks.push('PUBLISHED, ACTIVE and ENDED block simulation with valid dates, including direct form submission; reports remain readable');
  campaign.status = 'PUBLISHED';
  campaign.selectedLayoutId = a.layoutId;
  campaign.decision = 'KEEP_A';
  await go('/layouts-campaigns');
  await click('Layout B');
  await click('Campaign & launch');
  await click('Review selected Layout A');
  await until("document.querySelector('.f07-segment [aria-pressed=true]')?.textContent.trim() === 'Layout A'");
  checks.push('Review selected Layout A reopens the actual selected layout for legacy campaigns');
  campaign.selectedLayoutId = b.layoutId;
  campaign.decision = 'CHOOSE_B';
  await go('/layouts-campaigns');
  await until("document.querySelector('[aria-label^=BUNDLE] .f07-block-heading')?.innerText.includes('Recommended')");
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await capture('f07-mobile'); assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+2'), false, 'No mobile page overflow');
  assert.match(await evaluate("document.querySelector('.f07-board-heading p')?.textContent"), /products · Utility score/);
  assert.equal(await evaluate("document.querySelectorAll('.f07-layout-summary').length"), 1, 'The current layout has one summary on mobile');
  await click('Campaign & launch');
  await capture('f08-mobile'); assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+2'), false, 'No F08 mobile page overflow');
  checks.push('The current layout summary fits desktop and mobile');
  checks.push('read-only A and mobile layout');
  role = 'STORE_ADMIN'; await go('/store/layout'); await until("document.body.innerText.includes('Being prepared') || document.body.innerText.includes('Review these products before they go live.')");
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Save Layout B')"), false);
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Store Layout')"), false);
  checks.push('Store Admin read-only and legacy route opens F07 without duplicate navigation');
  await click('Campaign & launch'); await checkReportUtility();
  const rejectButton = "[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Reject campaign')";
  const rejectionWrites = () => calls.filter(call => call.path === '/api/campaigns/1/reject').length;
  const dialog = "document.querySelector('dialog[open][aria-labelledby=f08-reject-title]')";
  const feedbackField = 'dialog[open] textarea';
  const fillFeedback = (value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(feedbackField)});
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const submitRejection = () => click('Reject Campaign');
  const history = "document.querySelector('dialog[open][aria-labelledby=f08-rejection-history-title]')";
  const openPastFeedback = async () => { await click('More actions'); await click('View rejection history'); };
  const closeHistory = async () => { await click('Close rejection history'); await until(`!${history}`); };
  await click('Reject campaign'); await until('!!' + dialog);
  const { nodes } = await call('Accessibility.getFullAXTree');
  assert.ok(nodes.some(node => node.role?.value === 'dialog' && node.name?.value === 'Reject Campaign'));
  assert.ok(nodes.some(node => node.role?.value === 'textbox' && node.name?.value === 'Rejection Feedback'));
  const feedbackGap = await evaluate(`document.querySelector('#f08-reject-feedback').getBoundingClientRect().top
    - document.querySelector('label[for=f08-reject-feedback]').getBoundingClientRect().bottom`);
  assert.ok(feedbackGap >= 8, `Feedback label and textarea need space for the focus ring, got ${feedbackGap}px`);
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  assert.equal(await evaluate("document.activeElement.id"), 'f08-reject-feedback');
  assert.notEqual(await evaluate("getComputedStyle(document.activeElement).boxShadow + ':' + getComputedStyle(document.activeElement).outlineStyle"), 'none:none');
  await capture('campaign-rejection-dialog');
  await click('Cancel');
  await until('!' + dialog);
  assert.equal(rejectionWrites(), 0);
  await click('Reject campaign');
  for (const invalidFeedback of ['   ', '1234', '🛒'.repeat(4), 'x'.repeat(1001)]) {
    await fillFeedback(invalidFeedback);
    assert.equal(await evaluate(`${dialog}.querySelector('button[type=submit]').disabled`), true);
    assert.equal(await evaluate("document.querySelector('#f08-reject-feedback-count').textContent.trim()"),
      `${Array.from(invalidFeedback.trim()).length.toLocaleString('en-US')} / 1,000`);
    assert.equal(rejectionWrites(), 0);
  }
  rejectConflict = true;
  await fillFeedback('  Review the bundle quantities.  '); await submitRejection();
  await until(`document.querySelector('.f07-toast [role="alert"]')?.textContent.includes('Latest saved state loaded')`);
  assert.equal(rejectionWrites(), 1);
  assert.equal(rejections.length, 0);
  const banner = "document.querySelector('[aria-labelledby=f08-active-feedback-title]')";
  const option = "document.querySelector('#f07-campaign option:checked')";
  assert.equal(await evaluate(`!!${banner}`), false);
  assert.equal(await evaluate(`${option}.textContent.includes('Changes requested')`), false);
  const longFeedback = 'Move the anchor product. ' + 'Confirm that the recommended products belong with the anchor. '.repeat(4).trim();
  for (const rejection of ['Review bundle quantities.', longFeedback]) {
    const feedbackButton = rejection === longFeedback ? 'View feedback' : 'View history';
    await click('Reject campaign'); await fillFeedback('  ' + rejection + '  ');
    const before = rejectionWrites();
    await evaluate(`(() => {
      const form = ${dialog}.querySelector('form');
      form.requestSubmit();
      form.requestSubmit();
    })()`);
    await until("document.body.innerText.includes('Campaign returned to draft.')");
    assert.equal(rejectionWrites(), before + 1, 'double submit must send one request');
    assert.equal(await evaluate(rejectButton), false);
    assert.equal(await evaluate("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Show in store')"), false);
    assert.equal(await evaluate(`!!${history}`), false, 'A rejection does not open history or add an inline history card');
    await click(feedbackButton);
    await until(`${history}?.textContent.includes(${JSON.stringify(rejection)}) && ${history}.textContent.includes('Layout #2')`);
    assert.ok((await evaluate(`${history}.textContent`)).includes('Layout #2'));
    await closeHistory();
    role = 'MERCHANDISER'; await go('/layouts-campaigns');
    await until(`${option}?.textContent.includes('Changes requested') && ${banner}?.textContent.includes(${JSON.stringify(rejection)})`);
    assert.equal(await evaluate(`!!(${banner}.compareDocumentPosition(document.querySelector('.f07-tabs')) & Node.DOCUMENT_POSITION_FOLLOWING)`), true);
    assert.equal(await evaluate(`${banner}.textContent.includes('Campaign version')`), false, 'Revision metadata stays in the history dialog');
    assert.equal(await evaluate(`${banner}.getBoundingClientRect().height < 110 && document.documentElement.scrollWidth <= innerWidth + 2`), true, 'The compact banner fits mobile, including long feedback');
    await capture('campaign-rejection-banner');
    await click(feedbackButton);
    await until("document.activeElement.getAttribute('aria-label') === 'Close rejection history'");
    await until(`${history}?.textContent.includes(${JSON.stringify(rejection)})`);
    assert.equal(await evaluate(rejectButton), false);
    assert.equal(await evaluate(`${history}.querySelector('time').dateTime`), '2026-12-04T06:00:00Z');
    assert.equal(await evaluate("document.querySelector('#f07-tab-layout').getAttribute('aria-selected')"), 'true', 'Viewing feedback leaves the selected tab alone');
    await closeHistory();
    await click('Campaign & launch');
    await until("(() => { const choice = [...document.querySelectorAll('.f07-layout-choice')].find(button => button.querySelector('strong')?.textContent === 'Layout B'); if (!choice || choice.disabled) return false; choice.click(); return true; })()");
    await until("document.body.innerText.includes('Campaign decision saved.')");
    await click('Publish campaign');
    await until("!!document.querySelector('dialog[open][aria-labelledby=f08-publish-title]')", 'publish confirmation opens');
    await click('Confirm publish');
    await until("document.body.innerText.includes('Campaign published')");
    await until(`!${banner} && !${option}.textContent.includes('Changes requested')`);
    await openPastFeedback();
    await until(`${history}?.textContent.includes(${JSON.stringify(rejection)})`);
    await closeHistory();
    assert.equal(await evaluate(rejectButton), false);
    role = 'STORE_ADMIN'; await go('/store/layout'); await click('Campaign & launch');
  }
  await openPastFeedback();
  await until(`${history}?.querySelector('li')?.textContent.includes('Move the anchor product.')`);
  assert.equal(await evaluate(`${history}.querySelector('li').textContent.includes('Move the anchor product.')`), true, 'newest rejection appears first');
  await closeHistory();
  await click('Show in store'); await until("document.body.innerText.includes('Campaign is now live in your store.')");
  await openPastFeedback();
  await until(`${history}?.textContent.includes('Review bundle quantities.') && ${history}?.textContent.includes('Move the anchor product.')`);
  assert.equal(await evaluate(rejectButton), false);
  assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth + 2'), false);
  await capture('campaign-rejection-history');
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await capture('campaign-rejection-history-desktop');
  await closeHistory();
  checks.push('Rejection confirmation, compact mobile feedback, history dialog, stale reload, double-submit guard, and rejection records after republishing and activation');
  await click('Restore previous campaign'); await until("/Previous campaign restored|Campaign stopped/.test(document.body.innerText)");
  checks.push('Store Admin activation and rollback consume their correct response types');
  // No-transaction guidance in the create dialog (English text, one mapping): backend 400, and an empty snapshot list.
  role = 'MERCHANDISER'; await go('/layouts-campaigns'); await until("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'New campaign')");
  const setValue = (selector, value) => evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const proto=el.tagName==='SELECT'?HTMLSelectElement:HTMLInputElement;Object.getOwnPropertyDescriptor(proto.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  const guidance = "document.querySelector('dialog [data-guidance=no-transaction-data]')?.innerText.includes('This store has no transaction data yet. Import sales transactions to start.')";
  rejectCreate = true; await click('New campaign');
  await setValue('dialog input', 'Guidance check'); await setValue('select[aria-label="Analysis"]', '42');
  await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Create campaign'&&!b.disabled)"); await click('Create campaign');
  await until(guidance); assert.equal(await evaluate("document.querySelector('dialog').innerText.includes('A campaign requires a nonempty READY utility snapshot')"), false, 'the raw backend text is replaced by the guidance');
  assert.equal(await evaluate("document.querySelector('dialog [data-guidance=no-transaction-data]').innerText.includes('A Store Admin can import the transactions.')"), true, 'a Merchandiser cannot import: no button, a pointer to the Store Admin');
  assert.equal(await evaluate("![...document.querySelectorAll('dialog button')].some(b => b.textContent.trim() === 'Import transactions')"), true);
  rejectCreate = false; await click('Close create campaign');
  noAnalyses = true; noTransactions = true; await go('/layouts-campaigns'); await until("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'New campaign')"); await click('New campaign');
  await until(guidance); assert.equal(await evaluate("document.querySelector('dialog').innerText.includes('No completed Analysis is available')"), false);
  noTransactions = false; await go('/layouts-campaigns'); await until("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'New campaign')"); await click('New campaign');
  await until("document.querySelector('dialog').innerText.includes('No completed Analysis is available. Run one in Product Combination Analysis and approve its recommendations first.')");
  assert.equal(await evaluate("!document.querySelector('dialog [data-guidance=no-transaction-data]')"), true, 'no guidance while the Store has transactions');
  noAnalyses = false;
  checks.push('Create-campaign dialog: backend 400 and an empty Analysis list show the no-transaction guidance (no import button for a Merchandiser); with transactions the plain message stays');
  // Each Analysis error code shows its English message in the dialog; 404 and Analysis state conflicts reload the picker.
  await go('/layouts-campaigns'); await until("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'New campaign')"); await click('New campaign');
  await setValue('dialog input', 'Error check');
  await until("document.querySelector('dialog select[aria-label=Analysis]')?.value === '44'", 'newest selectable Analysis is preselected without F06');
  const expected = [
    [400, 'MINING_RUN_REQUIRED', 'Choose an Analysis before creating the campaign.', false],
    [404, null, 'This Analysis is no longer available in your store. The Analysis list was reloaded.', true],
    [409, 'ANALYSIS_NOT_COMPLETED', 'This Analysis has not completed. The Analysis list was reloaded; choose a completed Analysis.', true],
    [409, 'ANALYSIS_SNAPSHOT_NOT_READY', 'The snapshot of this Analysis is not ready. Choose another Analysis.', true],
    [400, 'ANALYSIS_SNAPSHOT_MISMATCH', 'The selected snapshot does not belong to this Analysis. Choose the Analysis again.', false],
    [400, 'RECOMMENDATION_NOT_FROM_ANALYSIS', "A recommendation does not come from this campaign's Analysis. The recommendation list was reloaded; remove it and try again.", false],
  ];
  for (const [status, errorCode, text, reloads] of expected) {
    createError = { status, code: errorCode };
    await until("[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Create campaign'&&!b.disabled)", 'create enabled for ' + errorCode);
    const pickerReads = calls.filter(c => c.path === '/api/layouts/analyses').length;
    const campaignReads = calls.filter(c => c.path === '/api/campaigns/1').length;
    await click('Create campaign');
    await until(`document.querySelector('dialog [role=alert]')?.innerText.includes(${JSON.stringify(text)})`, 'message for ' + (errorCode || status));
    assert.equal(await evaluate("document.querySelector('dialog').innerText.includes('Fixture backend text')"), false, 'raw backend text is not shown');
    await sleep(150);
    assert.equal(calls.filter(c => c.path === '/api/layouts/analyses').length > pickerReads, reloads, (errorCode || status) + ' picker reload');
    assert.equal(calls.filter(c => c.path === '/api/campaigns/1').length, campaignReads, 'a create error does not reload the selected campaign');
  }
  createError = { status: 409, code: null };
  const priorOptionReads = calls.filter(c => c.path === '/api/layouts/recommendations').length;
  await click('Create campaign');
  for (let i = 0; i < 50 && calls.filter(c => c.path === '/api/layouts/recommendations').length === priorOptionReads; i++) await sleep(20);
  assert.ok(calls.filter(c => c.path === '/api/layouts/recommendations').length > priorOptionReads, 'A stale approved recommendation must refresh options for the same Analysis');
  createError = null;
  const created = calls.filter(c => c.path === '/api/campaigns' && c.method === 'POST').length;
  await click('Create campaign'); await until("document.body.innerText.includes('Campaign created with')", 'campaign created');
  const createBody = JSON.parse(calls.filter(c => c.path === '/api/campaigns' && c.method === 'POST').at(-1).body);
  assert.equal(calls.filter(c => c.path === '/api/campaigns' && c.method === 'POST').length, created + 1);
  assert.equal(createBody.miningRunId, 44); assert.equal(createBody.name, 'Error check');
  checks.push('each Analysis error code (400 MINING_RUN_REQUIRED, 404, 409 ANALYSIS_NOT_COMPLETED, 409 ANALYSIS_SNAPSHOT_NOT_READY, 400 ANALYSIS_SNAPSHOT_MISMATCH, 400 RECOMMENDATION_NOT_FROM_ANALYSIS) shows its English message; create sends miningRunId');
  // Legacy campaign: legacy label in the campaign and report views, Layout B options by snapshot.
  const optionReads = () => calls.filter(c => c.path === '/api/layouts/recommendations').map(c => c.query);
  await go('/layouts-campaigns'); await until("document.querySelector('[aria-label^=BUNDLE] .f07-block-heading')?.innerText.includes('Recommended')");
  assert.equal(optionReads().at(-1), 'miningRunId=42&page=0&pageSize=100', 'Layout B options use the campaign Analysis');
  await click('Campaign & launch'); await until("document.querySelector('[data-report-source]')?.textContent === 'Source: Analysis #42'", 'report source');
  campaign.miningRunId = null; campaign.analysis = null; for (const report of reports) report.miningRunId = null;
  await go('/layouts-campaigns'); await until("document.querySelector('[data-campaign-source]')?.textContent === 'Legacy (no Analysis source)'", 'legacy label');
  assert.equal(optionReads().at(-1), 'snapshotId=1&page=0&pageSize=100', 'a legacy campaign keeps the snapshot-scoped options');
  await click('Campaign & launch'); await until("document.querySelector('[data-report-source]')?.textContent === 'Source: Legacy (no Analysis source)'", 'legacy report source');
  campaign.miningRunId = 42; campaign.analysis = analysisSummary(42, 1, '2026-11-01', '2026-11-10');
  checks.push('campaign and report views show the Analysis source or "Legacy (no Analysis source)"; Layout B options use miningRunId, legacy uses snapshotId');
  emptyRecommendations = true; b.placements[0].valid = false; b.placements[0].validationErrors = ['Fixture inventory changed'];
  await go('/layouts-campaigns'); await until("document.body.innerText.includes('Fixture inventory changed') && document.querySelector('[aria-label^=BUNDLE] .f07-block-heading')?.innerText.includes('Recommended')");
  checks.push('saved rows still render without a recommendation picker match and display server validation');
  role = 'STORE_ADMIN'; campaign.source = 'ANALYSIS'; campaign.status = 'PUBLISHED'; campaign.selectedLayoutId = b.layoutId;
  await go('/layouts-campaigns');
  await until("document.body.innerText.includes('Awaiting Store Admin approval') && !!document.querySelector('.f07-layout-summary')", 'Store Admin analysis review');
  assert.equal(await evaluate("document.body.innerText.includes('Customer suggestions')"), false,
    'Store Admin has no settings before activation');
  assert.equal(await evaluate("document.querySelector('#f07-tab-layout').getAttribute('aria-selected')"), 'true', 'Store Admin starts on the review and layout view');
  await evaluate("document.querySelector('#f07-tab-offers').click()");
  await until("!!document.querySelector('#f07-panel-offers:not([hidden]) .f07-campaign-card')");
  assert.equal(await evaluate("!!document.querySelector('#f07-panel-offers [aria-label=\"Add offer to current layout\"]')"), false, 'Store Admin has a read-only Offers tab');
  await click('Layout');
  assert.equal(await evaluate("document.querySelectorAll('.f07-library').length"), 0, 'Read-only Layout B has no unused editor sidebar');
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Show in store')"), true);
  await capture('store-admin-layout-b-review');
  campaign.decision = 'KEEP_A'; campaign.selectedLayoutId = a.layoutId;
  await go('/layouts-campaigns');
  await until("document.querySelector('.f07-segment button[aria-pressed=true]')?.textContent.includes('Layout A')", 'Store Admin starts on the selected Layout A');
  assert.match(await evaluate("document.querySelector('.f07-review-hint')?.textContent"), /Layout A is the layout sent to Store Admin for review/);
  await evaluate("[...document.querySelectorAll('.f07-segment button')].find(button => button.textContent.includes('Layout B')).click()");
  await until("document.querySelector('.f07-segment button[aria-pressed=true]')?.textContent.includes('Layout B')", 'Store Admin can compare Layout B');
  assert.match(await evaluate("document.querySelector('.f07-review-hint')?.textContent"), /Layout B is available for comparison.*Layout A is the layout sent for review/);
  await click('Review selected Layout A');
  await until("document.querySelector('.f07-segment button[aria-pressed=true]')?.textContent.includes('Layout A')", 'Review action returns to the selected layout');
  campaign.status = 'DRAFT'; campaign.unresolvedRejection = rejections[0];
  await go('/layouts-campaigns');
  await until("document.querySelector('.f07-layout-summary .f07-status-preparing')?.textContent === 'Being prepared'");
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Draft campaign\"], .f08-history-dialog')"), false,
    'A returned analysis campaign shows the layout and a compact status without extra cards');
  assert.equal(await evaluate("document.querySelectorAll('.f08-rejection-banner').length"), 1);
  await click('View feedback');
  await until(`${history}?.textContent.includes('Move the anchor product.')`);
  await closeHistory();
  campaign.status = 'PUBLISHED'; campaign.unresolvedRejection = null;
  campaign.source = 'OPERATIONAL'; campaign.layoutBId = null; campaign.selectedLayoutId = a.layoutId;
  await go('/layouts-campaigns');
  await until("document.body.innerText.includes('Awaiting Store Admin approval') && !!document.querySelector('.f07-layout-summary')", 'Store Admin operational review');
  assert.equal(await evaluate("document.querySelectorAll('.f07-library').length"), 0, 'Operational review uses one full-width layout');
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Show in store')"), true);
  await capture('store-admin-layout-a-review');
  checks.push('Store Admin gets one screen for both Layout A and Layout B review, with clear activation action and no editor sidebar');
  role = 'MERCHANDISER'; campaign.source = 'ANALYSIS'; campaign.layoutBId = b.layoutId; campaign.status = 'DRAFT';
  b.status = 'READY'; b.valid = true; b.validationErrors = []; b.placements.forEach(item => { item.valid = true; item.validationErrors = []; });
  await go('/layouts-campaigns'); await click('Choose layout to send');
  assert.equal(await evaluate("!!document.querySelector('.f07-layout-overview')"), false, 'Modern layout editor omits the scores panel');
  assert.match(await evaluate("document.querySelector('.f07-board-heading p')?.textContent"), /products · Utility score/);
  await until("!!document.querySelector('dialog[open] [aria-label=\"Choose layout to send\"]')", 'layout picker opens as a dialog');
  const writesBeforeChoice = calls.filter(item => item.method !== 'GET').length;
  await evaluate("document.querySelector('dialog[open] .f07-layout-choice:last-child').click()");
  assert.equal(calls.filter(item => item.method !== 'GET').length, writesBeforeChoice, 'Choosing a layout stays local until Send');
  assert.equal(await evaluate("document.querySelectorAll('#f07-campaign-review .f07-layout-choices').length"), 0, 'No duplicate inline chooser');
  await capture('choose-layout-dialog');
  await click('Cancel');
  await until("!document.querySelector('dialog[open]')");
  assert.equal(calls.filter(item => item.method !== 'GET').length, writesBeforeChoice, 'Cancel does not write a decision or publish');
  await click('Choose layout to send');
  await until("!!document.querySelector('dialog[open] [aria-label=\"Choose layout to send\"]')");
  await evaluate("document.querySelector('dialog[open] .f07-layout-choice:last-child').click()");
  await click('Send to Store Admin');
  await until("document.body.innerText.includes('Campaign published') && !document.querySelector('dialog[open]')");
  assert.equal(campaign.selectedLayoutId, b.layoutId);
  assert.equal(campaign.status, 'PUBLISHED');
  checks.push('Layout picker opens in a centered dialog; local selection, Cancel and no duplicate inline chooser');
  campaign.status = 'DRAFT';
  await go('/promotion-offers');
  const openOffers = () => evaluate("document.querySelector('#f07-tab-offers').click()");
  await until("location.pathname === '/layouts-campaigns' && !!document.querySelector('#f07-tab-offers')", 'legacy offers URL redirects to the campaign workspace');
  assert.equal(await evaluate("[...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Promotion Offers')"), false);
  await click('Layout A');
  await evaluate("document.querySelector('#f07-tab-layout').focus()");
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await until("document.body.innerText.includes('Save a promotion product on Layout A to create its offer.')");
  assert.equal(await evaluate("document.activeElement.id"), 'f07-tab-offers', 'Keyboard navigation focuses the Offers tab');
  assert.equal(await evaluate("!!document.querySelector('#f07-panel-offers [aria-label=\"Add offer to current layout\"]')"), false, 'No offer form action when the current layout has no targets');
  await click('Layout B');
  await click('Layout');
  await until("document.querySelector('#f07-panel-layout .f07-segment [aria-pressed=true]')?.textContent.trim() === 'Layout B'");
  await openOffers();
  await click('Add offer to current layout');
  await until("!!document.querySelector('dialog[open] select[name=offerTarget] option[value^=bundle]')", 'Bundle opens by default when it is the only eligible type');
  await click('Product');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate(`(() => {
    const modal = document.querySelector('.f07-offer-dialog[open]');
    return modal.scrollWidth <= modal.clientWidth
      && modal.querySelector('button[type=submit]').getBoundingClientRect().bottom <= innerHeight
      && !modal.querySelector('select')
      && modal.innerText.includes('No products in Product Promotions');
  })()`), true, 'The general offer form fits mobile and shows the product empty state without bundle options');
  await capture('promotion-offer-dialog-mobile');
  await click('Bundle');
  await until("!!document.querySelector('dialog[open] select[name=offerTarget] option[value^=bundle]')");
  assert.equal(await evaluate("document.querySelector('dialog[open] select[name=offerTarget] option[value^=product]') === null"), true);
  await click('Product');
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.querySelector('.f07-offer-dialog[open] .f07-offer-no-target button').click()");
  await until("document.activeElement.getAttribute('aria-label') === 'Search promotion products'");
  await until("document.querySelector('.f07-promotion-picker[open] .f07-library-card')?.textContent.includes('Product 19')");
  assert.equal(await evaluate("location.pathname"), '/layouts-campaigns');
  const layoutWritesBeforePicker = calls.filter(item => item.path.endsWith('/placements')).length;
  await click('Next promotion products');
  await until("document.querySelector('.f07-promotion-picker[open] .f07-library-card')?.textContent.includes('Product 20')");
  await click('Cancel adding promotion product');
  await until("!document.querySelector('.f07-promotion-picker[open]')");
  assert.equal(await evaluate("location.pathname === '/layouts-campaigns' && !document.querySelector('#f07-panel-offers').hidden"), true, 'Cancel stays on the Offers tab');
  assert.equal(calls.filter(item => item.path.endsWith('/placements')).length, layoutWritesBeforePicker, 'Cancel does not save a placement');
  await click('Add promotion product');
  await until("document.querySelector('.f07-promotion-picker[open] .f07-library-card')?.textContent.includes('Product 19')");
  await setValue('.f07-promotion-picker[open] [aria-label="Search promotion products"]', 'SKU-19');
  const readyBeforeOfferSetup = calls.filter(item => item.path.endsWith('/ready')).length;
  const readsBeforeStockError = calls.filter(item => item.method === 'GET' && item.path === '/api/layouts/2').length;
  rejectUnsellable = true;
  await click('Add & save Product 19 to Product Promotions');
  await until("document.querySelector('.f07-toast [role=alert]')?.textContent.includes('Check available stock and expiry')");
  assert.equal(await evaluate("!!document.querySelector('dialog[open] .f07-offer-target')"), false);
  assert.equal(calls.filter(item => item.method === 'GET' && item.path === '/api/layouts/2').length, readsBeforeStockError);
  assert.equal(b.placements.some(row => row.zone === 'PROMOTION' && row.productId === 19), false);
  await click('Add promotion product');
  await until("document.querySelector('.f07-promotion-picker[open] .f07-library-card')?.textContent.includes('Product 19')");
  await click('Add & save Product 19 to Product Promotions');
  await until("document.querySelector('dialog[open] .f07-offer-target')?.innerText.includes('Product 19')");
  assert.equal(await evaluate("location.pathname"), '/layouts-campaigns', 'The offer opens in the layout editor');
  assert.equal(calls.filter(item => item.path.endsWith('/placements')).length, layoutWritesBeforePicker + 2);
  assert.equal(b.status, 'DRAFT');
  assert.equal(calls.filter(item => item.path.endsWith('/ready')).length, readyBeforeOfferSetup, 'Saving a promotion placement does not mark the layout ready');
  assert.equal(b.placements.find(row => row.zone === 'PROMOTION')?.sourceRecommendationId, null);
  await evaluate(`document.querySelector('dialog[open] .f07-offer-target').closest('dialog')
    .querySelector('[aria-label="Close promotion offer"]').click()`);
  await until("!document.querySelector('dialog[open] .f07-offer-target')");
  await click('Layout');
  await click('Promotion products');
  await until("document.querySelector('[aria-label=\"Promotion products\"] .f07-library-card')?.textContent.includes('Product 19')");
  await click('Next promotion products');
  await until("document.querySelector('[aria-label=\"Promotion products\"] .f07-library-card')?.textContent.includes('Product 20')");
  await evaluate(`document.querySelector('summary[aria-label="Actions for product 9"]').click()`);
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"Zone for product 9\"]')"), false, 'Priority recommendations cannot switch sections');
  assert.ok(await evaluate("document.querySelector('[aria-label=\"Block for product 9\"]').getClientRects().length"), 'A recommendation can still move between blocks');
  await click('Add offer for Bundle Block 1');
  await until("document.querySelector('dialog[open] .f07-offer-target')?.innerText.includes('Bundle Block')");
  assert.ok(await evaluate("document.querySelectorAll('dialog[open] .f07-offer-target li').length >= 2"), 'Bundle members appear as individual rows');
  assert.equal(await evaluate("[...document.querySelectorAll('dialog[open] select option')].some(option => option.value === 'FIXED_PRICE')"), true);
  await until("document.querySelector('dialog[open] .f07-offer-preview')?.textContent.includes('Enter a discount')");
  assert.equal(await evaluate("document.querySelector('dialog[open] button[type=submit]').disabled"), true);
  await capture('bundle-offer-desktop');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate(`(() => {
    const modal = document.querySelector('dialog[open]');
    const body = modal.querySelector('.f07-offer-fields');
    return body.scrollWidth <= body.clientWidth && modal.querySelector('button[type=submit]').getBoundingClientRect().bottom <= innerHeight;
  })()`), true, 'The bundle form scrolls without hiding the footer on mobile');
  await capture('bundle-offer-mobile');
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await setValue('dialog[open] input[type=number]', '12');
  await setValue('dialog[open] input[name="startsAt"]', '2027-01-01T08:00');
  await setValue('dialog[open] input[name="endsAt"]', '2027-01-02T08:00');
  await click('Create offer');
  const bundleHeader = "document.querySelector('#f07-layout-b-BUNDLE-1 .f07-offer-block-heading')";
  await until(`${bundleHeader}?.querySelector('.f07-saved-offer')?.textContent === '12% off'`);
  assert.equal(await evaluate(`!!${bundleHeader}.querySelector('[aria-label="Add offer for Bundle Block 1"]')`), false);

  await go('/layouts-campaigns');
  await until(`${bundleHeader}?.querySelector('.f07-saved-offer')?.textContent === '12% off'`, 'Bundle discount persists across reloads');
  await click('Edit offer for Bundle Block 1');
  await until("document.querySelector('dialog[open] input[type=number]')?.value === '12'");
  assert.equal(await evaluate("document.querySelector('dialog[open] input[name=startsAt]').value"), '2027-01-01T08:00');
  assert.equal(await evaluate("document.querySelector('dialog[open] input[name=endsAt]').value"), '2027-01-02T08:00');
  await setValue('dialog[open] input[type=number]', '18');
  await click('Update offer');
  await until(`${bundleHeader}?.querySelector('.f07-saved-offer')?.textContent === '18% off'`);
  assert.equal(promotions.size, 1, 'Editing from the bundle updates the saved offer without creating another');

  await openOffers();
  await click('Add offer to current layout');
  await click('Bundle');
  await setValue('dialog[open] select[name=offerTarget]', 'bundle:1');
  await setValue('dialog[open] input[type=number]', '20');
  await setValue('dialog[open] input[name="startsAt"]', '2027-01-03T08:00');
  await setValue('dialog[open] input[name="endsAt"]', '2027-01-04T08:00');
  await click('Create offer');
  await until(`${bundleHeader}?.querySelector('.f07-saved-offer')?.textContent === '2 offers'`);
  await click('Layout');
  await click('Manage offers for Bundle Block 1');
  await until("document.querySelectorAll('#f07-panel-offers:not([hidden]) article').length === 2");
  assert.equal(await evaluate("document.querySelector('#f07-tab-offers .f07-tab-count')?.textContent"), '2');
  await click('Check saved offers');
  await until("document.querySelector('#f07-panel-offers').innerText.includes('Saved offers passed validation.')");
  await capture('campaign-offers-tab');
  await evaluate('window.confirm = () => true');
  await click('Remove offer');
  await until(`${bundleHeader}?.querySelector('.f07-saved-offer')?.textContent === '20% off'`);
  await click('Remove offer');
  await until(`!!${bundleHeader}.querySelector('[aria-label="Add offer for Bundle Block 1"]')`);

  await click('Layout');
  const promotionRow = "document.querySelector('[aria-label=\"Actions for product 19\"]')?.closest('.f07-placement')";
  const promotionActionsAligned = `(() => {
    const row = ${promotionRow};
    const offer = row?.querySelector('.f07-placement-actions .f07-add-layout-offer')?.getBoundingClientRect();
    const menu = row?.querySelector('.f07-placement-actions summary')?.getBoundingClientRect();
    return !!offer && !!menu && offer.right <= menu.left + 1
      && Math.abs((offer.top + offer.bottom) - (menu.top + menu.bottom)) <= 2;
  })()`;
  await until(promotionActionsAligned, 'Add offer sits to the left of the product menu');
  await click('Add offer for Product 19');
  await until("document.querySelector('dialog[open] .f07-offer-target')?.innerText.includes('Product 19')");
  assert.equal(await evaluate("document.querySelector('dialog[open] select')?.value"), 'PERCENT');
  await setValue('dialog[open] input[type=number]', '10');
  await setValue('dialog[open] input[name="startsAt"]', '2027-01-01T08:00');
  await setValue('dialog[open] input[name="endsAt"]', '2027-01-01T07:00');
  await until("document.querySelector('dialog[open] [role=alert]')?.textContent.includes('The offer must end after it starts.')");
  assert.equal(await evaluate("document.querySelector('dialog[open] button[type=submit]').disabled"), true);
  await setValue('dialog[open] input[name="endsAt"]', '2027-01-02T08:00');
  await until("!!document.querySelector('dialog[open] .f07-offer-preview')", 'offers preview the current and estimated price');
  await capture('promotion-offer-dialog');
  await click('Create offer');
  await until("document.body.innerText.includes('Offer saved.') && !document.querySelector('dialog[open]')");
  const productOffer = "document.querySelector('[aria-label=\"Edit offer for Product 19\"]')?.closest('.f07-placement-offer')";
  await until(`${productOffer}?.querySelector('.f07-saved-offer')?.textContent === '10% off'`);
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await until(promotionActionsAligned, 'Saved offer and product menu stay together on mobile');
  await evaluate(`${promotionRow}.querySelector('summary').click()`);
  assert.equal(await evaluate(`${promotionRow}.querySelector('.f07-placement-action-panel').getBoundingClientRect().top >=
    ${promotionRow}.querySelector('.f07-placement-details').getBoundingClientRect().bottom`), true, 'Opening the product menu places its controls below the product');
  await evaluate(`${promotionRow}.querySelector('summary').click()`);
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await openOffers();
  await click('Add offer to current layout');
  await until("!!document.querySelector('dialog[open] select[name=offerTarget] option[value=\"product:19:1\"]')");
  assert.equal(await evaluate("document.querySelector('dialog[open] select[name=offerTarget] option[value^=bundle]') === null"), true);
  await click('Close promotion offer');
  await click('Layout');
  await click('Edit offer for Product 19');
  await until("document.querySelector('dialog[open] input[type=number]')?.value === '10'");
  await setValue('dialog[open] input[type=number]', '15');
  await click('Update offer');
  await until(`${productOffer}?.querySelector('.f07-saved-offer')?.textContent === '15% off'`);
  await openOffers();
  await click('Remove offer');
  await until("document.body.innerText.includes('Offer removed.')");
  await until("!!document.querySelector('[aria-label=\"Add offer for Product 19\"]')");
  requireBelowCost = true;
  role = 'STORE_ADMIN'; campaign.status = 'PUBLISHED'; campaign.decision = 'CHOOSE_B'; campaign.selectedLayoutId = b.layoutId;
  await go('/layouts-campaigns');
  invalidPromotion = true;
  const activationCount = calls.filter(item => item.path.endsWith('/activate')).length;
  await click('Show in store');
  await until("document.body.innerText.includes('Promotion periods overlap.')");
  assert.equal(calls.filter(item => item.path.endsWith('/activate')).length, activationCount);
  invalidPromotion = false;
  await click('Show in store');
  await until("document.querySelector('dialog[open]')?.innerText.includes('Approve below-cost pricing')");
  assert.equal(campaign.status, 'PUBLISHED');
  const approvals = () => calls.filter(item => item.path.endsWith('/activate') && JSON.parse(item.body).confirmBelowCost === true).length;
  assert.equal(approvals(), 0);
  await click('Cancel');
  assert.equal(approvals(), 0);
  await click('Show in store');
  await click('Approve and activate');
  await until("document.body.innerText.includes('Campaign is now live in your store.')");
  assert.equal(approvals(), 1);
  checks.push('The Offers tab keeps the selected layout, validates and manages saved offers, and preserves inline edits and below-cost approval');
  policy.phase3Capacity = { version: 1, totalPlacements: 30, sections: {} };
  role = 'MERCHANDISER';
  await go('/layouts-campaigns');
  await click('New campaign');
  assert.equal(await evaluate("document.querySelector('dialog[open] select')?.value"), 'ANALYSIS');
  await until("!!document.querySelector('dialog[open] [aria-label=Analysis]')", 'the original analysis field is visible on entry');
  assert.equal(await evaluate("document.querySelector('dialog[open] select:nth-of-type(1)')?.closest('label')?.textContent.includes('Campaign source')"), true);
  await setValue('dialog[open] select', 'OPERATIONAL');
  await until("!document.querySelector('dialog[open] [aria-label=Analysis]')", 'operational campaign needs no analysis');
  assert.equal(await evaluate("[...document.querySelectorAll('dialog[open] label')].some(label => label.textContent.includes('Priority suggestions') && label.getClientRects().length)"), true);
  await setValue('dialog[open] input[required]', 'Fresh this week');
  await capture('campaign-create-original');
  await click('Create campaign');
  await until("document.querySelector('[aria-label=\"Product source\"] [aria-pressed=true]')?.textContent === 'Priority products'", 'single-layout editor starts on priority products');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Search promotion products\"]').getClientRects().length"), 0);
  await click('Promotion products');
  await until("document.querySelector('[aria-label=\"Search promotion products\"]').getClientRects().length > 0", 'promotion source opens on demand');
  assert.equal(await evaluate("document.querySelector('[aria-label=\"Search priority products\"]').getClientRects().length"), 0);
  await click('Priority products');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, 'The guided editor fits a narrow viewport');
  await capture('guided-campaign-mobile');
  checks.push('Campaign creation keeps the original source and priority fields; the layout editor shows one product source at a time on mobile');
  operationalCampaign.createdAt = '2026-12-31T00:00:00Z';
  operationalCampaign.priorityMode = 'STOCK_ONLY';
  retiredRows = [1, 2, 3].map((id, index) => ({ ...placement(id, null, index), zone: 'STOCK', placementId: id,
    productName: 'Retired ' + id, valid: false, validationErrors: [retiredMessage] }));
  await go('/layouts-campaigns');
  await until(`!!document.querySelector('button[aria-label="Remove Retired 1"]')`, 'legacy stock draft');
  for (const id of [1, 3, 2]) {
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.f07-validation li')].map(li => li.textContent)"), [retiredMessage]);
    const dimensions = await evaluate(`(() => {
      const button = document.querySelector('button[aria-label="Remove Retired ${id}"]');
      button.focus();
      const label = button.previousElementSibling.getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      return [rect.width, rect.height, Math.max(rect.left - label.right, rect.top - label.bottom)];
    })()`);
    assert(dimensions.every((value, i) => value >= (i === 2 ? 8 : 44)), '44px Remove target with space after the name');
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await until(`!document.querySelector('button[aria-label="Remove Retired ${id}"]')`, 'removed stock placement ' + id);
    const focused = await evaluate(`document.activeElement === document.querySelector('.f07-layout-summary h2')
      ? 'heading' : document.activeElement.getAttribute('aria-label') ?? document.activeElement.tagName`);
    assert.equal(focused, id === 2 ? 'heading' : 'Remove Retired 2', 'focus after removing ' + id);
  }
  checks.push('Legacy stock has one message, spaced controls and keyboard focus after each removal');
  retiredRows = [];
  operationalCampaign.createdAt = '2026-10-31T00:00:00Z';
  await go('/layouts-campaigns');
  await until("document.querySelector('#f07-campaign:not([disabled])')?.value === '1'", 'A fresh visit selects the newest campaign even if an older campaign has no snapshot');
  checks.push('Opening layouts directly selects the latest campaign in Backend order');
  campaign.source = undefined;
  campaign.status = 'DRAFT';
  campaign.layoutBId = b.layoutId;
  operationalCampaign = null;
  const bundles = policy.zones.find(section => section.zone === 'BUNDLE');
  bundles.maxBlocks = 6;
  b.placements = [1, 2, 3, 4, 5, 6, 7].map((id, index) => ({
    ...placement(id, options[0]), zone: 'BUNDLE', blockNo: Math.floor(index / 2) + 1,
    position: index + 1, placementId: 3000 + index, sourceRecommendationId: null,
  }));
  b.status = 'DRAFT';
  b.valid = false;
  await go('/layouts-campaigns');
  const bundleHeading = zone => `#f07-layout-b-BUNDLE-${zone} button.f07-collapse-toggle`;
  const expandedGroup = zone => evaluate(`document.querySelector('${bundleHeading(zone)}')?.getAttribute('aria-expanded')`);
  await until("document.querySelectorAll('.f07-bundle-zone article').length === 4");
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(expandedGroup)), ['true', 'false', 'false', 'true']);
  assert.match(await evaluate("document.querySelector('.f07-bundle-zone .f07-zone-counts').innerText"), /1 group needs review/);
  await click('Bundle 4');
  assert.equal(await expandedGroup(4), 'false');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#f07-layout-b-BUNDLE-4')).outlineStyle"), 'solid');
  await click('Bundle 4');
  assert.equal(await evaluate("document.querySelector('#f07-layout-b-BUNDLE-2 .f07-collapse-body').getClientRects().length"), 0);
  await click('Bundle 2');
  assert.equal(await expandedGroup(2), 'true');
  await click('Product bundles');
  assert.equal(await evaluate("document.querySelector('.f07-bundle-zone .f07-collapse-body').getClientRects().length"), 0);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.f07-bundle-zone')).outlineStyle"), 'solid');
  await click('Product bundles');
  assert.equal(await expandedGroup(2), 'true');
  checks.push('Long layouts collapse extra groups, keep issues visible and remember section and group toggles');
  campaign.source = 'ANALYSIS';
  policy.phase3Capacity.totalPlacements = 6;
  b.validationErrors = ['Layout exceeds configured total placement capacity 6'];
  await go('/layouts-campaigns');
  const totalCapacityNotice = 'This layout uses 7 of 6 allowed placements. Remove 1 placement to continue.';
  await until(`document.querySelector('.f07-validation')?.textContent.includes(${JSON.stringify(totalCapacityNotice)})`);
  const capacityMessages = await evaluate(`[...document.querySelectorAll('.f07-validation li')]
    .map(item => item.textContent).filter(line => line.includes('placements') || line.includes('placement capacity'))`);
  assert.deepEqual(capacityMessages, [totalCapacityNotice], 'Saved and local total-capacity warnings are shown once');
  checks.push('An over-capacity layout shows one warning with the total and the number of placements to remove');

  policy.phase3Capacity.totalPlacements = 100;
  b.validationErrors = [];
  b.placements = Array.from({ length: 24 }, (_, index) => ({
    ...placement(index + 1), zone: 'FBT', blockNo: Math.floor(index / 2) + 1,
    position: index + 1, placementId: 4000 + index, valid: index !== 23,
  }));
  b.placements.push(...Array.from({ length: 26 }, (_, index) => ({
    ...placement(index === 24 ? 101 : index === 25 ? 102 : 101 + index), zone: 'BUNDLE',
    blockNo: Math.floor(index / 2) + 1, position: index + 1, placementId: 5000 + index,
  })), { ...placement(150), zone: 'BANNER', placementId: 6000 });
  const fbt = "document.querySelector('[aria-label=\"FBT zone\"]')";
  const bundlesInEditor = "document.querySelector('[aria-label=\"BUNDLE zone\"]')";
  const fbtSearch = '[aria-label="Search groups in Frequently bought together"]';
  const bundleSearch = '[aria-label="Search groups in Product bundles"]';
  await go('/layouts-campaigns');
  await until(`${fbt}?.textContent.includes('Groups 1–10 of 12')`);
  await until(`${bundlesInEditor}?.textContent.includes('Groups 1–10 of 13')`);
  assert.equal(await evaluate(`${fbt}.querySelectorAll('article').length`), 10);
  assert.equal(await evaluate("!!document.querySelector('[aria-label=\"BANNER zone\"] .f07-group-browser')"), false);
  await evaluate(`${fbt}.querySelector('article button.f07-collapse-toggle').click()`);
  await evaluate(`${fbt}.querySelectorAll('article button.f07-collapse-toggle')[1].click()`);
  assert.equal(await evaluate(`${fbt}.querySelectorAll('article button[aria-expanded=true]').length`), 1);
  await click('Next groups in Frequently bought together');
  await until(`${fbt}.textContent.includes('Groups 11–12 of 12')`);
  assert.equal(await evaluate(`${bundlesInEditor}.querySelectorAll('article').length`), 10);
  await setValue(fbtSearch, 'SKU-23');
  await until(`${fbt}.textContent.includes('Groups 1–1 of 1') && !!${fbt}.querySelector('#f07-layout-b-FBT-12')`);
  await setValue(fbtSearch, '');
  await click('Needs review in Frequently bought together (1)');
  await until(`${fbt}.querySelectorAll('article').length === 1 && !!${fbt}.querySelector('#f07-layout-b-FBT-12')`);
  await click('Bundle 2');
  await evaluate("document.querySelector('#f07-layout-b-BUNDLE-2 [aria-label=\"Actions for product 103\"]').click()");
  await setValue('#f07-layout-b-BUNDLE-2 [aria-label="Block for product 103"]', '12');
  await click('Next groups in Product bundles');
  await click('Bundle 12');
  await until("document.querySelector('#f07-layout-b-BUNDLE-12')?.innerText.includes('Product 103')");
  await openOffers();
  await until("!document.querySelector('#f07-panel-offers').hidden && document.querySelector('.f07-unsaved-banner')?.textContent.includes('before changing its offers')");
  assert.equal(await evaluate("document.querySelector('#f07-panel-offers [aria-label=\"Add offer to current layout\"]').disabled"), true);
  await click('Layout');
  await until("document.querySelector('#f07-layout-b-BUNDLE-12')?.innerText.includes('Product 103')", 'Switching tabs preserves unsaved moves and the open bundle page');
  await setValue(bundleSearch, 'Product 104');
  await until(`${bundlesInEditor}.querySelectorAll('article').length === 1`);
  await evaluate("document.querySelector('.f07-conflict-links a[href=\"#f07-layout-b-BUNDLE-13\"]').click()");
  await until("document.querySelector('#f07-layout-b-BUNDLE-13 .f07-collapse-toggle')?.getAttribute('aria-expanded') === 'true'");
  assert.equal(await evaluate(`${fbt}.querySelectorAll('article').length`), 1, 'Bundle navigation preserves the FBT review filter');
  checks.push('Large sections page independently, filter groups, move products across pages, and open duplicate groups from validation');
  assert.deepEqual(unexpected, []); assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: 'PASS', checks, realBackendWrites: 0, artifacts }, null, 2));
} finally { ws?.close(); chrome.kill(); }
