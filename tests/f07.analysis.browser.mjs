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
let ws, serial = 0;
const pending = new Map(), errors = [], calls = [], unexpected = [], checks = [];
let analysesEmpty=false,analysesFailure=false,recommendationError=false,hold41=false;
let role = 'MERCHANDISER', conflict = false, invalidSave = false, emptyRecommendations = false, noSnapshots = false, noTransactions = false, rejectCreate = false;
const reports = [];
const names = ['Sữa tươi nguyên chất', 'Cà phê rang xay', 'Trà xanh thanh mát', 'Bánh quy bơ', 'Mật ong hoa nhãn', 'Gạo thơm', 'Dầu ăn thực vật', 'Nước cam tươi', 'Sữa chua', 'Ngũ cốc'];
const product = id => ({ id, sku: 'SKU-' + id, name: names[id - 1] || 'Product ' + id,
  imageUrl: id === 10 ? null : origin + '/images/customer-home/fresh/milk.webp' });
const options = [
  { recommendationId: 101, type: 'BUNDLE', productIds: [1, 2] },
  { recommendationId: 102, type: 'CROSS_SELL', productIds: [3, 4] },
  { recommendationId: 103, type: 'BANNER', productIds: [5] },
  { recommendationId: 104, type: 'FBT', productIds: [6, 7] },
  { recommendationId: 105, type: 'BUNDLE', productIds: [1, 8] },
  { recommendationId: 106, type: 'BUNDLE', productIds: [9, 10] }
].map(option => ({ ...option, snapshotId: 1, utility: 52000, version: 1 }));
const campaign = { campaignId: 1, snapshotId: 1, miningRunId:41, name: 'Weekend essentials', status: 'DRAFT', version: 1, layoutAId: 1, layoutBId: 2, selectedLayoutId: null, decision: null, decisionReportId: null, reportIds: [], createdAt: '2026-11-01T00:00:00Z' };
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
async function until(expression, label = expression) { for (let i = 0; i < 150; i++) { try{if(await evaluate('Boolean('+expression+')'))return;}catch(e){if(!/context|navigat/i.test(e.message||''))throw e;} await sleep(80); } throw new Error('UI timeout: ' + label); }
async function click(label) { const expr = '[...document.querySelectorAll("button")].find(b=>b.getClientRects().length&&!b.disabled&&(b.getAttribute("aria-label")===' + JSON.stringify(label) + '||b.textContent.trim()===' + JSON.stringify(label) + '))'; await until('(()=>{const button=' + expr + ';if(!button)return false;button.click();return true;})()', 'Click ' + label); }
async function go(path) { await call('Page.navigate', { url: origin + path }); await sleep(500); }
async function capture(name) { const shot = await call('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64')); }
async function checkScoreDescriptions(viewport) {
  const cards = await evaluate(`Array.from(document.querySelectorAll('.f07-score')).slice(0,2).map(card => {
    const lines = Array.from(card.querySelectorAll('small'));
    return lines.length === 2 && lines[1].getBoundingClientRect().top >= lines[0].getBoundingClientRect().bottom;
  })`);
  assert.deepEqual(cards, [true, true], `Product count and Priority coverage occupy separate lines on ${viewport}`);
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname;
  if (!path.startsWith('/api/')) return call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  calls.push({ path, query:url.search, method: request.method, body: request.postData });
  let body, code = 200;
  const headers = [{ name: 'Content-Type', value: 'application/json' }];
  if (['/api/auth/login', '/api/auth/refresh'].includes(path)) { body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' }; headers.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-csrf; Path=/; SameSite=Strict' }); }
  else if (path === '/api/auth/me') body = { userId: 12, name: 'Layout Designer', email: 'fixture@example.invalid', roleCode: role, storeId: 1, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/utility/config') body = { config: { alpha: 0.5, beta: 0.5, lambda: 0, salesWindowDays: 30, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaPolicy: { lambdaMax: 0.5, version: 1, scoringVersion: 'W2_EXPIRY_SEASON_V1' }, lambdaValid: true };
  else if (/^\/api\/products\/\d+$/.test(path)) body = product(Number(path.split('/').at(-1)));
  else if (path === '/api/layouts/policy') body = policy;
  else if (path === '/api/campaigns/1') body = campaign;
  else if (path === '/api/campaigns' && request.method === 'POST' && rejectCreate) { code = 400; body = { error: 'A campaign requires a nonempty READY utility snapshot' }; }
  else if(path==='/api/campaigns'&&request.method==='POST'){const value=JSON.parse(request.postData);assert.deepEqual(Object.keys(value).sort(),['miningRunId','name','recommendationIds']);assert.ok([41,42].includes(value.miningRunId));assert.ok(value.recommendationIds.every(id=>value.miningRunId===42?id===201:id!==201));campaign.miningRunId=value.miningRunId;campaign.name=value.name;body=campaign;}
  else if(path==='/api/layouts/analyses'&&analysesFailure){code=503;body={error:'Fixture analyses unavailable'};}
  else if(path==='/api/layouts/analyses'){const index=Number(url.searchParams.get('page'));body={items:analysesEmpty?[]:[{miningRunId:41+index,requestId:11+index,snapshotId:1,minUtilMode:'ABSOLUTE',minUtilValue:25,completedAt:'2026-12-01T01:00:00Z',snapshotRangeStart:'2026-11-01',snapshotRangeEnd:'2026-11-10',approvedRecommendationCount:999}],page:index,pageSize:1,totalElements:analysesEmpty?0:2};}
  else if (path === '/api/campaigns') body = page([campaign]);
  else if (path === '/api/transactions') body = { content: noTransactions ? [] : [{ transactionId: 1 }], page: 0, pageSize: 1, totalElements: noTransactions ? 0 : 5 };
  else if (path === '/api/mining/snapshots' && noSnapshots) body = page([]);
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
  else if(path==='/api/layouts/recommendations'){const run=url.searchParams.get('miningRunId');assert.ok(run? !url.searchParams.has('snapshotId'):url.searchParams.get('snapshotId')==='1');while(run==='41'&&hold41)await sleep(20);if(recommendationError){code=503;body={error:'Fixture recommendation unavailable'};}else body=page(emptyRecommendations?[]:run==='42'?[{...options[0],recommendationId:201}]:options);}
  else if (path === '/api/layouts/1') body = a;
  else if (path === '/api/layouts/2' || path === '/api/layouts/2/preview') body = b;
  else if (path === '/api/layouts/2/placements') {
    const value = JSON.parse(request.postData);
    assert.deepEqual(Object.keys(value).sort(), ['expectedVersion', 'placements']);
    for (const row of value.placements) {
      assert.deepEqual(Object.keys(row).sort(), ['blockNo', 'position', 'productId', 'sourceRecommendationId', 'zone']);
      assert.ok(row.blockNo > 0 && row.position > 0);
    }
    if (invalidSave) { invalidSave = false; code = 400; body = { error: 'Fixture validation rejected the placement' }; }
    else if (conflict || value.expectedVersion !== b.version) {
      if (conflict) b.version++;
      conflict = false; code = 409; body = { error: 'Layout version is stale' };
    } else {
      b.version++; b.status = 'DRAFT';
      b.placements = value.placements.map(row => ({ ...placement(row.productId, options.find(item => item.recommendationId === row.sourceRecommendationId)), ...row }));
      b.valid = b.placements.length > 0; b.validationErrors = []; b.weightedUtilityScore = b.placements.length * 18000;
      b.equalSizeProductCount = b.placements.length; b.equalSizeBaselineScore = b.placements.length * 17000;
      b.priorityCoverage = 0; b.priorityCoverageDenominator = b.placements.length;
      campaign.version++; campaign.decision = null; body = b;
    }
  } else if (path === '/api/layouts/2/ready') { assert.equal(JSON.parse(request.postData).expectedVersion, b.version); b.status = 'READY'; body = b; }
  else if (path === '/api/campaigns/1/reports') body = page(reports);
  else if (path === '/api/campaigns/1/simulations') {
    const value = JSON.parse(request.postData);
    assert.equal(value.expectedCampaignVersion, campaign.version); assert.equal(value.expectedLayoutBVersion, b.version);
    body = { reportId: 1, campaignId: 1, snapshotId: 1, createdBy: 12, sourceNamespace: 'F04_DATABASE_V1', createdAt: '2026-11-25T00:00:00Z', rangeStart: value.rangeStart, rangeEnd: value.rangeEnd, datasetHash: 'fixture-dataset-hash', evaluationCount: 20, simulated: true, algorithmVersion: 'OFFLINE_REPLAY_V4', assumptions: { comparisonMode: 'EQUAL_SIZE_TOP_N_OF_A', comparedProductCountN: b.placements.length }, layouts: [a, b].map(layout => ({ layoutId: layout.layoutId, role: layout.role, layoutVersion: layout.version, hitRate: { numerator: 10, denominator: 20, rate: 0.5 }, capturedUtility: { numerator: 200, denominator: 400, rate: 0.5 }, bundleConversion: { numerator: 0, denominator: 20, rate: 0 }, priorityCoverage: 0, priorityCoverageDenominator: b.placements.length })) };
    reports.push(body);
  }
  else if (path === '/api/campaigns/1/decision') { const value = JSON.parse(request.postData); assert.equal(value.expectedVersion, campaign.version); assert.equal(value.reportId, 1); campaign.decision = value.decision; campaign.selectedLayoutId = value.decision === 'KEEP_A' ? 1 : 2; campaign.version++; body = campaign; }
  else if (path === '/api/campaigns/1/publish') { assert.equal(JSON.parse(request.postData).expectedVersion, campaign.version); campaign.status = 'PUBLISHED'; campaign.version++; body = campaign; }
  else if (path === '/api/campaigns/1/activate') { assert.equal(role, 'STORE_ADMIN'); assert.equal(JSON.parse(request.postData).expectedVersion, campaign.version); campaign.status = 'ACTIVE'; campaign.version++; body = campaign; }
  else if (path === '/api/campaigns/1/rollback') { assert.equal(role, 'STORE_ADMIN'); campaign.status = 'ENDED'; campaign.version++; body = { defaultLayout: true, campaign: null, layout: null }; }
  else if (path === '/api/storefront/active-layout') body = { defaultLayout: true, campaign: null, layout: null };
  else if (path === '/api/mining/requests') body = { items: [], page: 0, pageSize: 20, totalElements: 0 };
  else if (path === '/api/recommendations/expiry-push') body = { items: [], page: 0, pageSize: 1, totalElements: 0, asOfDate: '2026-11-30' };
  else if (/^\/api\/products\/\d+$/.test(path)) body = product(Number(path.split('/').at(-1)));
  else { unexpected.push(path); code = 599; body = { error: 'Unconfigured fixture endpoint' }; }
  return call('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: headers, body: Buffer.from(JSON.stringify(body)).toString('base64') });
}

try {
  for (let i = 0; i < 100 && !existsSync(join(artifacts, 'DevToolsActivePort')); i++) await sleep(100);
  const port = readFileSync(join(artifacts, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  const target = (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(tab => tab.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  ws.addEventListener('message', event => { const data = JSON.parse(event.data); if (data.id) { const promise = pending.get(data.id); pending.delete(data.id); if (promise) data.error ? promise.reject(data.error) : promise.resolve(data.result); } else if (data.method === 'Fetch.requestPaused') void fixture(data.params).catch(error => {if(!/Invalid InterceptionId/.test(error.message))errors.push(error.message);}); else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text); else if (data.method === 'Page.javascriptDialogOpening') void call('Page.handleJavaScriptDialog', { accept: true }); });
  await call('Runtime.enable'); await call('Page.enable'); await call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await call('Emulation.setDeviceMetricsOverride', { width: 1480, height: 1100, deviceScaleFactor: 1, mobile: false });
  await go('/login');
  const service = "(await import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name)).authService";
  await until("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')");
  assert.equal(await evaluate('(async()=> (await ' + service + ".login({email:'fixture@example.invalid',password:'fixture'})).success)()"), true);

  const setField=async(selector,value)=>evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
  await go('/layouts-campaigns?miningRunId=42');await until('document.body.innerText.includes("No campaign for this Analysis")');
  assert.equal(calls.filter(c=>c.path==='/api/campaigns/1').length,0,'No unrelated campaign detail is opened');assert.equal(calls.filter(c=>c.path==='/api/campaigns'&&c.method==='POST').length,0,'No automatic creation');
  await click('New campaign');await until(`document.querySelector('select[aria-label="Select analysis"]')?.value==='42'`);await click('Cancel');
  await go('/layouts-campaigns?miningRunId=41');await until('document.querySelector(".f07-context-meta")?.textContent.includes("Analysis #41")');
  await go('/layouts-campaigns');await until('!!document.querySelector(".f07-context-meta")');await click('New campaign');
  await until(`document.querySelector('select[aria-label="Select analysis"]')?.options.length===3`);
  assert.ok(calls.some(c=>c.path==='/api/layouts/analyses'&&c.query.includes('page=1')));
  assert.ok(await evaluate('document.querySelector("dialog").textContent.includes("Min Utility ABSOLUTE: 25")'));
  await setField('dialog input','Analysis campaign');
  await setField('select[aria-label="Select analysis"]','42');await until('document.querySelector("dialog").textContent.includes("1 approved groups")');const oldCalls=calls.filter(c=>c.path==='/api/layouts/recommendations'&&c.query.includes('miningRunId=41')).length;hold41=true;await setField('select[aria-label="Select analysis"]','41');for(let i=0;i<100&&calls.filter(c=>c.path==='/api/layouts/recommendations'&&c.query.includes('miningRunId=41')).length===oldCalls;i++)await sleep(20);assert.ok(calls.filter(c=>c.path==='/api/layouts/recommendations'&&c.query.includes('miningRunId=41')).length>oldCalls);await setField('select[aria-label="Select analysis"]','42');await until('document.querySelector("dialog").textContent.includes("1 approved groups")');
  assert.equal(await evaluate('document.querySelector("dialog").textContent.includes("999 approved groups")'),false);
  await click('Create campaign');hold41=false;await until('!document.querySelector("dialog").open');await click('Refresh');await until('document.querySelector(".f07-context-meta").textContent.includes("Analysis #42")');
  assert.ok(calls.filter(c=>c.path==='/api/layouts/recommendations').at(-1).query.includes('miningRunId=42'));
  const created=JSON.parse(calls.find(c=>c.path==='/api/campaigns'&&c.method==='POST').body);assert.deepEqual(created.recommendationIds,[201]);assert.equal(created.miningRunId,42);
  await click('New campaign');await setField('select[aria-label="Select analysis"]','42');await until('document.querySelector("dialog").textContent.includes("1 approved groups")');recommendationError=true;await setField('select[aria-label="Select analysis"]','41');await until('document.querySelector("dialog").textContent.includes("Could not load recommendations")');
  assert.equal(await evaluate('[...document.querySelectorAll("dialog button")].find(b=>b.textContent.includes("Create campaign")).disabled'),true);
  recommendationError=false;await click('Retry recommendations');await until('document.querySelector("dialog").textContent.includes("approved groups ready")');await evaluate('[...document.querySelectorAll("dialog button")].find(b=>b.textContent==="Cancel").click()');await until('!document.querySelector("dialog").open');
  campaign.miningRunId=null;await go('/layouts-campaigns');await until('document.body.innerText.includes("Legacy: no Analysis source")');await until('document.querySelector(".f07-designer")||document.querySelector(".f07-context-meta")');
  await sleep(200);assert.ok(calls.filter(c=>c.path==='/api/layouts/recommendations').at(-1).query.includes('snapshotId=1'));assert.equal(campaign.miningRunId,null);
  analysesEmpty=true;await go('/layouts-campaigns');await click('New campaign');await until('document.querySelector("dialog").textContent.includes("No eligible completed Analysis")');await click('Cancel');
  analysesEmpty=false;analysesFailure=true;await go('/layouts-campaigns');await click('New campaign');await until('document.querySelector("dialog").textContent.includes("Retry analyses")');analysesFailure=false;await click('Retry analyses');await until(`document.querySelector('select[aria-label="Select analysis"]').options.length===3`);await click('Cancel');
  analysesEmpty=false;emptyRecommendations=true;await go('/layouts-campaigns');await click('New campaign');await until('document.querySelector("dialog").textContent.includes("0 approved groups")');assert.ok(await evaluate('document.querySelector("dialog").textContent.includes("No approved recommendations available")'));assert.ok(await evaluate('document.querySelector("dialog").textContent.includes("You can build your layout manually or use approved recommendations when available.")'));await setField('dialog input','Empty eligible recommendations');await click('Create campaign');await until('!document.querySelector("dialog").open');assert.deepEqual(JSON.parse(calls.filter(c=>c.path==='/api/campaigns'&&c.method==='POST').at(-1).body).recommendationIds,[]);
  await click('Refresh');await until('document.querySelector(".f07-context-meta")?.textContent.includes("Analysis #41")');
  await until(`!!document.querySelector('[aria-label="Add manual product 11"]')`);
  await click('Layout A');
  assert.equal(await evaluate(`(!document.querySelector('[aria-label="Add manual product 11"]')||document.querySelector('[aria-label="Add manual product 11"]').disabled)`),true,'Baseline A stays read-only without recommendations');
  await click('Layout B');await click('Add manual product 11');await click('Save Layout B');await until('document.body.innerText.includes("Layout B saved.")');
  assert.equal(b.placements.length,1);assert.equal(b.placements[0].sourceRecommendationId,null);
  await click('Mark ready');await until('document.body.innerText.includes("Layout B is ready")');
  await click('Campaign & launch');
  await setField('[aria-label="Evaluation start"]','2026-11-11');await setField('[aria-label="Evaluation end"]','2026-11-20');
  await click('Run offline simulation');await until('document.body.innerText.includes("Offline simulation report saved")');
  assert.ok(calls.some(c=>c.path.endsWith('/simulations')),'Manual-only ready Layout B supports simulation');
  await click('Layout design');emptyRecommendations=false;await click('Refresh');await until(`!!document.querySelector('[aria-label="Add recommendation 101"]')`);
  assert.ok(calls.filter(c=>c.path==='/api/layouts/recommendations').at(-1).query.includes('miningRunId=41'));
  role='STORE_ADMIN';await go('/layouts-campaigns');await until('!!document.querySelector(".f07-context-meta")');
  assert.equal(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Save Layout B"||b.textContent.trim()==="New campaign")'),false);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'PASS',checks:['paginated analyses sharing Snapshot','create miningRunId payload and run-specific recommendations','switch source clears stale results','recommendation error and retry','campaign reload scope','legacy snapshot fallback','empty analyses and empty eligible recommendations','read-only baseline without recommendations','manual-only Layout B save, ready and F08 simulation','refresh newly approved recommendations','Store Admin read-only'],realBackendWrites:0},null,2));
} catch(e){console.log(JSON.stringify({result:'FAIL',error:e.stack||JSON.stringify(e),context:await evaluate('document.body.innerText'),calls:calls.slice(-12),unexpected,errors},null,2));process.exitCode=1;} finally {ws?.close();chrome.kill();}
