// Browser integration with HTTP fixtures only; never a real Backend E2E result.
// Start Vite, then node --import tsx tests/f03.browser.mjs.
// ALL /api requests are intercepted before navigation; unexpected requests fail closed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { samplePngBase64 } from './image-fixtures.mjs';
import { configView, scores, matrix, legacyMatrix, season, snapshot } from './f03.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const root = resolve(tmpdir()), profile = mkdtempSync(join(root, 'paspm-f03-browser-')), artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(root, 'paspm-f03-preview-'));
const chrome = spawn(process.env.F03_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fixtureRole, cdp, initId;
let fixtureNow = null;
const calls = [], unexpected = [], errors = [], checks = [];
let compactListApiMutations = 0;
let precisionFixture = false;
const state = { emptyMatrix:false,noTransactions:false,noData:false,snapshotNoData:false,singleMatrix:false,catalogUnavailable:false,config: structuredClone(configView), seasons: [structuredClone(season)], memberships: new Map([[1, []]]), seasonConflict: false, seasonDelay: 0, duplicate: false, deleteConflict: false, assignError: false, assignExisting: false, scores: structuredClone(scores), scoreDelay: 0, expiryEmpty: false, expiryError: false, historyEmpty: false, historyError: false, created: false, empty: false, ready: true, warnings: [], previewDelay: 0, createDelay: 0, snapshotError: false, snapshotNetworkError: false, createId: 122, createdCount: 0, lastCreatedSnapshot: null, snapshotTotal: null, previewError: false, configError: false, forbiddenMatrix: false, matrixMode: 'W2', unsupported: false };
class CDP {
  next = 0; pending = new Map(); listeners = new Map();
  constructor(ws) { this.ws = ws; ws.addEventListener('message', e => { const data = JSON.parse(e.data); if (data.id) { const p = this.pending.get(data.id); if (!p) return; this.pending.delete(data.id); data.error ? p.reject(new Error(data.error.message)) : p.resolve(data.result); } else for (const handler of this.listeners.get(data.method) || []) void handler(data.params); }); }
  call(method, params = {}) { return new Promise((resolve, reject) => { const id = ++this.next; const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, method === 'Page.captureScreenshot' ? 30000 : 10000); this.pending.set(id, { resolve: v => { clearTimeout(timer); resolve(v); }, reject: e => { clearTimeout(timer); reject(e); } }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  on(name, callback) { this.listeners.set(name, [...this.listeners.get(name) || [], callback]); }
}
async function evaluate(expression) { const r = await cdp.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; }
async function until(expression, label) { const end = Date.now() + 10000; while (Date.now() < end) { if (await evaluate(expression)) return; await sleep(50); } throw new Error('UI timeout: ' + label); }
const visible = "([...document.querySelectorAll('main')].map(e=>e.innerText).join(' ').replace(/\\s+/g,' '))";
const has = text => until(visible + '.toLowerCase().includes(' + JSON.stringify(text.toLowerCase()) + ')', text);
const buttons = "[...(document.querySelector('dialog[open]')||document.querySelector('main')).querySelectorAll('button')].filter(b=>b.getClientRects().length)";
async function click(text) { await until(buttons + '.some(b=>b.innerText.trim()===' + JSON.stringify(text) + '&&!b.disabled)', 'click ' + text); await evaluate(buttons + '.find(b=>b.innerText.trim()===' + JSON.stringify(text) + ').click()'); }
async function aria(label) { const expr = "[...document.querySelectorAll('main button')].find(b=>b.getAttribute('aria-label')===" + JSON.stringify(label) + '&&b.getClientRects().length&&!b.disabled)'; await until('Boolean(' + expr + ')', label); await evaluate(expr + '.focus()'); await evaluate(expr + '.click()'); }
async function enabled(text) { return evaluate(buttons + '.some(b=>b.innerText.trim()===' + JSON.stringify(text) + '&&!b.disabled)'); }
async function tab(text) { await click(text); await has(({ Configuration: 'Utility Configuration', Seasons: 'Seasons', 'Product Weights': 'Product Weights', 'Weight Settings': 'Weight Settings', Preview: 'Utility Preview', Snapshots: 'Utility Snapshots' })[text]);
  assert.ok(await evaluate(`(() => {
    const planner = document.querySelector('.f03-planner');
    const navs = planner.querySelectorAll('nav[aria-label="Utility Planner tabs"]');
    const heading = [...planner.querySelectorAll('h1')].find(node => node.getClientRects().length);
    const active = navs[0]?.querySelector('[aria-current="page"]');
    return navs.length === 1 && heading?.getBoundingClientRect().top >= navs[0].getBoundingClientRect().bottom
      && active?.textContent === ${JSON.stringify(text)};
  })()`), 'One navigation above the active page heading');
}
async function input(label, value) { await until("[...document.querySelectorAll('input[aria-label="+JSON.stringify(label)+"]')].some(e=>e.getClientRects().length&&!e.matches(':disabled'))", 'Ready '+label); if (value && /^\d{4}-\d{2}-\d{2}/.test(value) && await evaluate('Boolean(document.querySelector('+JSON.stringify('input[aria-label='+JSON.stringify(label)+'][data-app-date-kind]')+'))')) { const [date,time] = value.split('T'); value = date.split('-').reverse().join('/') + (time ? ' '+time : ''); } assert.equal(await evaluate("(()=>{const e=[...document.querySelectorAll('input[aria-label=" + JSON.stringify(label) + "]')].find(e=>e.getClientRects().length);if(!e||e.disabled)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e," + JSON.stringify(value) + ");e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()"), true, label); }
async function choose(id) { await input('Select product', 'SKU-' + id); await until("[...document.querySelectorAll('[role=option]')].some(e=>e.innerText.split('\\n')[0].trim().split(' ')[0]===" + JSON.stringify('SKU-' + id) + ')', 'Product SKU-' + id); await evaluate("[...document.querySelectorAll('[role=option]')].find(e=>e.innerText.split('\\n')[0].trim().split(' ')[0]===" + JSON.stringify('SKU-' + id) + ').click()'); }
async function selectFilter(label, value) {
  await evaluate("(()=>{const e=document.querySelector('select[aria-label=" + JSON.stringify(label) + "]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e," + JSON.stringify(value) + ");e.dispatchEvent(new Event('change',{bubbles:true}));})()");
}
async function productImageReadOnly(name) {
  const root = "document.querySelector(\"dialog[open][aria-label='Product Priority Details']\")";
  const image = root + ".querySelector(\"img[alt='Product 001']\")";
  await until('!!' + image + ' && ' + image + '.complete && ' + image + '.naturalWidth > 0', 'product image in the priority dialog');
  assert.equal(await evaluate(image + ".getAttribute('src')"), '/api/public/products/1/images/fixture.png', name + ': the uploaded (relative) image is shown');
  const controls = await evaluate("(()=>{const d=" + root + ";return [!!d.querySelector('input[type=file]'),[...d.querySelectorAll('button')].some(b=>/^(Upload|Remove image|Choose image)/.test(b.innerText.trim()))]})()");
  assert.deepEqual(controls, [false, false], name + ': the image is read-only (no upload or remove control)');
}
async function openProduct(id) {
  await input('Search Name or SKU', 'Product ' + String(id).padStart(3, '0'));
  await sleep(300);
  await aria('View Details for Product ' + String(id).padStart(3, '0') + ' (SKU-' + id + ')');
  await has('Product Priority Details');
}
async function merchantProductChecks() {
  const before = calls.length, scoreCalls = () => calls.filter(c => /\/products\/\d+\/scores$/.test(c.path)).length;
  const catalog = "document.querySelector('table[aria-label=\"Product priorities catalog\"]')";
  const dialog = "document.querySelector('dialog[open][aria-label=\"Product Priority Details\"]')";
  const initialScores = scoreCalls();
  state.categoryError=true; await tab('Product Weights'); await has('Product 001');
  await has('Unable to load categories'); state.categoryError=false; await click('Retry Categories');
  await until("document.querySelector('select[aria-label=\"Filter Category\"]').options.length===3",'Category retry');
  assert.equal(await evaluate(catalog + '.tBodies[0].rows.length'), 10);
  assert.equal(scoreCalls(), initialScores, 'Listing never requests priorities for each row');
  assert.equal(calls.slice(before).some(c => c.path === '/api/utility/expiry-push-batches'), false);
  assert.equal(await evaluate("[...document.querySelectorAll('input[aria-label=\"Select product\"]')].some(e=>e.getClientRects().length)"), false);
  await pageNext('products'); await has('Page 2 of 13'); await has('Product 011');
  await aria('Sort by Stock'); await has('Page 1 of 13');
  await until(catalog + ".tBodies[0].rows[0].innerText.includes('Product 001')", 'Server stock ascending');
  await aria('Sort by Stock'); await until(catalog + ".tBodies[0].rows[0].innerText.includes('Product 121')", 'Server stock descending across all pages');
  assert.ok(calls.some(c => c.path === '/api/products' && c.query.includes('sortBy=stockQuantity') && c.query.includes('sortDirection=desc') && c.query.includes('pageSize=10')));
  for (const [label, by] of [['Stock priority','stockPriority'],['Days to sell out','estimatedDaysToSellOut']]) {
    await aria('Sort by '+label); await until(catalog+".closest('[aria-busy]').getAttribute('aria-busy')==='false'", label+' sort settled');
    const read=new URLSearchParams(calls.filter(c=>c.path==='/api/products').at(-1).query);
    assert.equal(read.get('sortBy'),by); assert.equal(read.get('includePriority'),'true');
  }
  await aria('Sort by Stock'); await has('Page 1 of 13'); await aria('Sort by Stock'); await until(catalog + ".tBodies[0].rows[0].innerText.includes('Product 121')", 'Back to stock descending');
  await selectFilter('Filter Category','1'); await selectFilter('Filter Status','INACTIVE');
  await input('Search Name or SKU','Product 00'); await sleep(300);
  await until(catalog + '.tBodies[0].rows.length===2', 'Combined catalog filters');
  assert.ok(calls.some(c=>c.path==='/api/products'&&new URLSearchParams(c.query).get('categoryId')==='1'&&new URLSearchParams(c.query).get('status')==='INACTIVE'&&new URLSearchParams(c.query).get('search')==='Product 00'));
  await input('Search Name or SKU','no such product'); await has('No products match');
  await selectFilter('Filter Category',''); await selectFilter('Filter Status',''); await input('Search Name or SKU',''); await has('Product 121');
  state.productError = true; await click('Refresh Products'); await has('Unable to load products'); state.productError = false; await click('Retry Products'); await has('Product 121');
  assert.equal(await evaluate("document.querySelectorAll('select[aria-label=\"Product sort field\"],button[aria-label=\"Toggle product sort direction\"]').length"),0,'No separate sort toolbar');
  assert.equal(await evaluate(catalog + ".querySelectorAll('thead th button[aria-label=\"Sort by SKU\"]').length"),0,'Product header has no secondary SKU action');
  assert.equal(await evaluate('[...' + catalog + ".querySelectorAll('thead th')].every(e=>e.querySelectorAll('button').length<=1)"),true,'One sort action per column');
  assert.equal(await evaluate('[...'+catalog+".querySelectorAll('thead th')].every(e=>getComputedStyle(e).fontSize==='13px'&&getComputedStyle(e).fontWeight==='600')&&[..."+catalog+".querySelectorAll('.paspm-product-sort')].every(e=>getComputedStyle(e).color==='rgb(75, 85, 99)'&&getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(e).fontWeight===(e.dataset.active==='true'?'700':'600'))"),true,'F03 neutral semibold header styling');
  await aria('Sort by Product name'); await has('Product 001');
  assert.equal(await evaluate("[..."+catalog+".querySelectorAll('.paspm-product-sort svg')].every(e=>getComputedStyle(e).width==='14px'&&getComputedStyle(e).height==='14px')"),true,'F03 uses shared F02 product sort icon size');
  const beforeSortLayout=await evaluate(`(()=>{const t=${catalog};return {widths:[...t.tHead.rows[0].cells].map(e=>e.getBoundingClientRect().width),height:t.tHead.getBoundingClientRect().height}})()`);
  state.productDelay=350;await aria('Sort by Category');
  await until(catalog+".closest('[aria-busy]').getAttribute('aria-busy')==='true'",'Catalog sort pending');
  assert.deepEqual(await evaluate(`(()=>{const t=${catalog};return {widths:[...t.tHead.rows[0].cells].map(e=>e.getBoundingClientRect().width),height:t.tHead.getBoundingClientRect().height}})()`),beforeSortLayout,'Catalog header stays stable during sorting');
  await until(catalog+".closest('[aria-busy]').getAttribute('aria-busy')==='false'",'Catalog sort settled');state.productDelay=0;
  for (const width of [1280,1366,1440,1920,1024,820,390,320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,'Catalog page fits '+width);
    if(width>=1280) assert.equal(await evaluate(`(()=>{const t=${catalog},r=t.tBodies[0].rows[0],b=r.querySelector('button').getBoundingClientRect(),c=r.cells[r.cells.length-1].getBoundingClientRect();return t.scrollWidth<=t.clientWidth+1&&b.right<=c.right&&b.left>=c.left&&getComputedStyle(t).tableLayout==='fixed'})()`),true,'View Details visible without horizontal scroll '+width);
    else assert.equal(await evaluate("document.querySelector('ul[aria-label=\"Product priority cards\"]').getClientRects().length>0"),true);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await click('View All Batches Due for Push'); await has('2 days overdue');
  assert.equal(calls.filter(c=>c.path==='/api/utility/expiry-push-batches').at(-1).query.includes('productId='),false);
  await click('Hide All Batches');
  const beforeOpenBatches=count('/api/utility/expiry-push-batches');
  await openProduct(1); await has('Selected Season'); await has('Holiday'); await productImageReadOnly('Merchandiser');
  assert.equal(scoreCalls(),initialScores+1); assert.equal(count('/api/utility/expiry-push-batches'),beforeOpenBatches,'Opening priorities does not automatically load batches');
  assert.equal(await evaluate(dialog + ".querySelectorAll('input,select,textarea').length"),0,'Priorities are read-only');
  assert.equal(await evaluate(dialog + ".innerText.includes('Clear Product')"),false);
  await evaluate(dialog + ".querySelector('button[aria-label=\"Close dialog\"]').focus()"); await key('Tab',8);
  assert.equal(await evaluate('document.activeElement.innerText'),'Close','Shift Tab wraps to last control'); await key('Tab');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'Close dialog','Tab traps focus');
  state.scores={...structuredClone(scores),seasonId:3,seasonWeight:0.9,activeSeasons:[{...scores.activeSeasons[0],seasonId:7,name:'Equal Weight Later ID',weight:0.9},{...scores.activeSeasons[0],seasonId:3,name:'Backend Selected Season',weight:0.9}]};
  await click('Refresh Weights'); await has('Backend Selected Season');
  state.scores={...structuredClone(scores),seasonId:null,seasonWeight:0,activeSeasons:[],expiryRisk:0,batchesMissingPushDay:[10],warnings:['MISSING_PUSH_DAY','SLOW_MOVING_NO_RECENT_SALES']};
  await click('Refresh Weights'); await has('No active season');
  await evaluate(dialog + ".querySelector('details > summary').parentElement.open=true"); await has('No recent sales');
  state.scores={...state.scores,ready:false,lambdaValid:false,weightValue:null}; await click('Refresh Weights'); await has('Unavailable'); await has('Priority Strength exceeds');
  state.scoreError=true; await click('Refresh Weights'); await has('The service is temporarily unavailable'); state.scoreError=false;
  state.scores=structuredClone(scores); await click('Retry Weights'); await has('Readiness');
  state.wrongScore=true; await click('Refresh Weights'); await has('do not match this product'); state.wrongScore=false; await click('Retry Weights'); await has('Readiness');
  state.scores={...structuredClone(scores),weightValue:9.99};state.scoreDelay=700;await click('Refresh Weights');await has('Loading product priorities');
  await key('Escape'); await until('!'+dialog,'Escape closes read in flight');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'View Details for Product 001 (SKU-1)','Close restores opener focus');
  state.scores=structuredClone(scores);state.scoreDelay=0;await openProduct(2);await has('Readiness');await sleep(750);
  assert.equal(await evaluate(dialog + ".querySelector('[data-priority-product]').dataset.priorityProduct"),'2');
  assert.equal(await evaluate(dialog + ".innerText.includes('9.99')"),false,'Late Product 1 response never appears in Product 2');
  await evaluate("[..."+dialog+".querySelectorAll('summary')].find(e=>e.innerText==='Batches Due for Push').parentElement.open=true");await has('Batches for Product 002');await has('2 days overdue');
  await input('Push Analysis Date','2026-11-10');await has('As of 10/11/2026');
  assert.ok(calls.some(c=>c.path==='/api/utility/expiry-push-batches'&&c.query.includes('productId=2')&&c.query.includes('asOfDate=2026-11-10')));
  state.expiryEmpty=true;await click('Refresh Batches');await has('No batches are due');state.expiryEmpty=false;state.expiryError=true;await click('Refresh Batches');await has('The service is temporarily unavailable');state.expiryError=false;await click('Refresh Batches');await has('2 days overdue');
  for (const width of [1440,820,390,320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate(`(()=>{const d=${dialog},r=d.getBoundingClientRect(),body=d.querySelector('.f03-season-dialog-body');return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1&&body.scrollHeight>body.clientHeight&&document.documentElement.scrollWidth<=innerWidth+1})()`),true,'Priority modal scrolls internally at '+width);
  }
  await click('Close'); await until('!'+dialog,'Close button closes Details');
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await openProduct(121);await has('Readiness');
  await evaluate("history.pushState({},'', '/f03/preview');window.dispatchEvent(new PopStateEvent('popstate'))");await has('Utility Snapshots');await until('!'+dialog,'Route change removes priorities modal');
  await tab('Product Weights');assert.equal(await evaluate('Boolean('+dialog+')'),false);
  assert.equal(calls.slice(before).some(c=>c.method!=='GET'&&!c.path.startsWith('/api/auth/')),false,'Catalog, scores and batches never write');
  assert.equal(calls.slice(before).filter(c=>c.path==='/api/products').every(c=>new URLSearchParams(c.query).get('pageSize')==='10'),true,'Only ten products fetched per page');
  checks.push('Merchandiser catalog: GET-only 10/page, combined search/category/status, backend global sort and pagination, empty/error/retry; no eager score/batch reads; modal refresh/error/mismatch/late-response isolation, native focus/Escape/restore, lazy scoped Push Day batches, all-store batches and 1280–1920 desktop/320–1024 responsive layout');
}
// A new fixture session models reopening the page; there is no refresh control.
async function loadSettingsFixture(role='Merchandiser') {
  const before=count('/api/utility/config','GET');await session(role,'/f03/configuration');
  for(let i=0;i<200&&count('/api/utility/config','GET')===before;i++)await sleep(10);
  assert.equal(count('/api/utility/config','GET'),before+1,'Opening settings loads once');
  await has('Relative Importance');
}
async function settingsLoadingChecks() {
  const before=calls.length,puts=count('/api/utility/config','PUT');
  state.configReadError=true;await session('Merchandiser','/f03/configuration');await has('Retry Settings');
  await has('The service is temporarily unavailable');
  assert.equal(await evaluate("document.querySelector('main').innerText.includes('Refresh Settings')||document.querySelector('main').innerText.includes('Adjust priorities for future calculations')"),false,'The toolbar is removed, including on failure');
  state.configReadError=false;state.configReadDelay=300;await click('Retry Settings');await has('Save Settings');state.configReadDelay=0;
  const reads=count('/api/utility/config','GET');
  await input('Sales Window','31');await input('Priority Strength','0.234567');
  await tab('Snapshots');await has('Save your changes in Weight Settings');await tab('Weight Settings');
  await evaluate("window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'))");await sleep(100);
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Sales Window\"]').value"),'31');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').value"),'0.234567');
  assert.equal(count('/api/utility/config','GET'),reads,'Background events and tab changes do not reload over the draft');
  for(const width of [1440,820,390]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate("(()=>{const f=document.querySelector('form'),b=f.querySelector('button[type=submit]'),r=b.getBoundingClientRect(),box=f.getBoundingClientRect();return ['flex-end','flow-end'].includes(getComputedStyle(b.parentElement).justifyContent)&&Math.abs(r.right-box.right)<1&&f.lastElementChild.contains(b)&&document.documentElement.scrollWidth<=innerWidth+1})()"),true,'Save Settings is bottom-right at '+width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  state.configReadError=true;await session('Store Admin','/f03/configuration');await has('Retry Settings');
  state.configReadError=false;await click('Retry Settings');await has('Read-only saved importance.');
  assert.equal(await enabled('Save Settings'),false);assert.equal(await evaluate("[...document.querySelectorAll('form input')].every(e=>e.matches(':disabled'))"),true);
  assert.equal(count('/api/utility/config','PUT'),puts,'Loading, retrying and typing do not auto-save');
  assert.equal(calls.slice(before).some(c=>c.path.startsWith('/api/utility/')&&c.method!=='GET'),false);
  checks.push('Settings automatically load once, failed GET has error-only Retry, no Refresh toolbar, unsaved precision survives background events/tab navigation, bottom-right Save desktop/mobile and Store Admin remains read-only');
}
async function nativeSpin(label,direction) {
  const selector="[...document.querySelectorAll('input')].find(e=>e.getAttribute('aria-label')==="+JSON.stringify(label)+"&&e.getClientRects().length&&!e.matches(':disabled'))";
  await until('Boolean('+selector+')','Native input '+label);
  await evaluate(selector+".scrollIntoView({block:'center'})");await evaluate("new Promise(r=>requestAnimationFrame(r))");
  const rect=await evaluate("(()=>{const e="+selector+",r=e.getBoundingClientRect(),style=getComputedStyle(e);return {x:r.right-parseFloat(style.paddingRight)-6,y:r.top+r.height/2+("+direction+"===1?-4:4)}})()");
  await cdp.call('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x,y:rect.y});
  await cdp.call('Input.dispatchMouseEvent',{type:'mousePressed',x:rect.x,y:rect.y,button:'left',clickCount:1});
  await cdp.call('Input.dispatchMouseEvent',{type:'mouseReleased',x:rect.x,y:rect.y,button:'left',clickCount:1});
  await sleep(50);
}
async function prioritySteppingChecks() {
  const original=structuredClone(state.config),before=count('/api/utility/config','PUT');
  const value=()=>evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').value");
  await input('Priority Strength','0.2');
  for(const expected of ['0.3','0.4','0.5']) {await nativeSpin('Priority Strength',1);assert.equal(await value(),expected);}
  assert.equal(await evaluate("document.querySelectorAll('button[aria-label=\"Increase Priority Strength\"],button[aria-label=\"Decrease Priority Strength\"]').length"),0,'No custom spinner buttons');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').parentElement.tagName"),'LABEL','The original input layout is preserved');
  await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').focus()");
  await key('ArrowDown');assert.equal(await value(),'0.4');await key('ArrowUp');assert.equal(await value(),'0.5');
  await key('ArrowUp');assert.equal(await value(),'0.5','Keyboard respects the policy maximum');
  await input('Priority Strength','0.05');await nativeSpin('Priority Strength',-1);assert.equal(await value(),'0.0');
  await key('ArrowDown');assert.equal(await value(),'0.0','Keyboard cannot go below zero');
  state.config.config.lambda=0.333333;await loadSettingsFixture();
  await until("document.querySelector('input[aria-label=\"Priority Strength\"]')?.value==='0.333333'",'Saved precise strength preserved');
  await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').focus();document.querySelector('input[aria-label=\"Priority Strength\"]').blur()");
  assert.equal(await value(),'0.333333');
  await nativeSpin('Priority Strength',1);assert.equal(await value(),'0.433333');
  await nativeSpin('Priority Strength',-1);assert.equal(await value(),'0.333333');
  state.config.lambdaPolicy.lambdaMax=0.345678;await loadSettingsFixture();await has('Allowed Priority Strength: 0');
  await until("document.querySelector('input[aria-label=\"Priority Strength\"]')?.max==='0.345678'",'Actual fractional policy loaded');
  await nativeSpin('Priority Strength',1);assert.equal(await value(),'0.345678');
  await input('Priority Strength','0.234567');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').validity.stepMismatch"),false);
  assert.equal(await enabled('Save Settings'),true,'Valid manual precision remains saveable');
  assert.equal(count('/api/utility/config','PUT'),before,'Loading, stepping and typing never auto-save');
  await click('Save Settings');await has('Weight Settings saved');
  assert.equal(JSON.parse(calls.findLast(c=>c.path==='/api/utility/config'&&c.method==='PUT').body).lambda,0.234567);
  state.config.lambdaPolicy.lambdaMax='9007199254741000.5';state.config.config.lambda='9007199254740992.123456';await loadSettingsFixture();
  await nativeSpin('Priority Strength',1);assert.equal(await value(),'9007199254740992.223456','Native up must not infer down from a rounded browser value');
  await nativeSpin('Priority Strength',-1);assert.equal(await value(),'9007199254740992.123456');
  state.config=original;await loadSettingsFixture();
  await until("document.querySelector('input[aria-label=\"Priority Strength\"]')?.value==="+JSON.stringify(String(original.config.lambda)),'Original fixture restored');
  checks.push('Priority Strength exact 0.1 spinner/ArrowUp/ArrowDown increments, lower/fractional upper bounds, saved/manual precision, no step mismatch or auto-save and unchanged numeric API payload');
}
async function confirmationOpen() {
  await until("Boolean(document.querySelector('dialog[open][aria-label=\"Create Snapshot\"]'))",'Create Snapshot confirmation');
}
async function confirmSnapshot() {await confirmationOpen();await click('Create Snapshot');}
async function snapshotCreated(id) {await has('Snapshot created successfully');await until('Boolean(document.querySelector(\'[data-created-snapshot="'+id+'"]\'))','Actual created Snapshot #'+id);}
async function snapshotAnalysisHandoffChecks() {
  state.config=structuredClone(configView);state.matrixMode='W2';state.unsupported=false;state.historyCount=2;state.historyEmpty=false;state.historyError=false;
  state.createId=1002;state.createWarnings=[];state.snapshotTotal=null;
  await session('Merchandiser','/f03/snapshots');await has('Create Snapshot');
  await click('Create Snapshot');await confirmSnapshot();await snapshotCreated(1002);
  assert.equal(await evaluate("document.querySelector('[data-create-snapshot]').closest('section').querySelector('h2').innerText"),'Snapshot created successfully');
  for(const width of [1440,390,320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate("(()=>{const s=document.querySelector('[data-created-snapshot]');return s.scrollWidth<=s.clientWidth+1&&!s.innerText.includes('warning saved')&&!s.innerText.includes('warnings saved')&&[...s.querySelectorAll('button')].map(e=>e.innerText).join('|')==='Create Another Snapshot|View Details|Continue to Analysis'})()"),true,'Compact success actions at '+width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  const posts=count('/api/mining/requests','POST');
  await click('Continue to Analysis');await until("document.querySelector('#mining-submit-title + p')?.innerText.trim()==='Snapshot #1002 selected'",'Exact selection for Snapshot #1002');
  assert.equal(await evaluate('location.pathname+location.search'),'/mining?view=setup&snapshotId=1002');
  assert.ok(calls.some(c=>c.path==='/api/utility/snapshots/1002'&&c.method==='GET'));
  assert.equal(await evaluate("[...document.querySelectorAll('input[name=snapshotId]')].some(e=>e.checked&&e.value!=='1002')"),false,'No different snapshot is selected even when the target is outside the loaded page');
  await until("document.querySelector('#mining-submit-title')?.closest('section').querySelector('form button[type=submit]')?.disabled===false",'Selected snapshot can open confirmation');
  await evaluate("document.querySelector('#mining-submit-title').closest('section').querySelector('form button[type=submit]').click()");await until("document.querySelector('dialog[open]')?.innerText.includes('Start an analysis using Snapshot #1002?')",'Exact snapshot analysis confirmation');await click('Cancel');
  assert.equal(count('/api/mining/requests','POST'),posts,'Navigation and confirmation do not submit mining');
  const pending={snapshotId:777,requestKey:'009f3ef1-d4ba-4291-9854-b74c6878d26b'};
  const reads=count('/api/utility/snapshots/1002','GET');
  await session('Merchandiser','/mining?view=setup&snapshotId=1002',pending);await has('Saved submission');await has('Snapshot #777');await has('Snapshot #2');
  assert.equal(await evaluate("document.querySelector('#mining-submit-title').closest('section').querySelector('form button[type=submit]').disabled"),true);
  assert.equal(await evaluate("[...document.querySelectorAll('input[name=snapshotId]')].every(e=>e.disabled)"),true,'Pending submission keeps all snapshot selection locked');
  assert.equal(count('/api/utility/snapshots/1002','GET'),reads,'Handoff does not replace or revalidate a pending submission');
  assert.deepEqual(await evaluate('JSON.parse(sessionStorage.getItem("paspm:f05:efim:v3:Merchandiser:usr-12:store:1"))'),pending);
  await click('Discard saved attempt');await until("document.querySelector('#mining-submit-title + p')?.innerText.trim()==='Snapshot #1002 selected'",'Exact selection for Snapshot #1002');
  state.handoffMissing=true;
  await session('Merchandiser','/mining?view=setup&snapshotId=1002');await has('No other snapshot was selected.');
  assert.equal(await evaluate("document.querySelector('#mining-submit-title').closest('section').querySelector('form button[type=submit]').disabled"),true);assert.equal(await evaluate("!!document.querySelector('input[name=snapshotId]:checked')"),false);
  state.handoffMissing=false;await click('Retry Snapshot Selection');await until("document.querySelector('#mining-submit-title + p')?.innerText.trim()==='Snapshot #1002 selected'",'Exact selection for Snapshot #1002');
  const beforeDelayed=count('/api/utility/snapshots/1002','GET');state.handoffDelay=700;
  await session('Merchandiser','/mining?view=setup&snapshotId=1002');await has('Checking Snapshot #1002');
  for(let attempt=0;attempt<100&&count('/api/utility/snapshots/1002','GET')===beforeDelayed;attempt++)await sleep(20);
  assert.ok(count('/api/utility/snapshots/1002','GET')>beforeDelayed);state.handoffDelay=0;
  await evaluate("history.pushState({screen:'f05-mining'},'', '/mining?view=setup&snapshotId=1003');window.dispatchEvent(new PopStateEvent('popstate'))");
  await until("document.querySelector('#mining-submit-title + p')?.innerText.trim()==='Snapshot #1003 selected'",'Exact selection for Snapshot #1003');await sleep(750);
  assert.equal(await evaluate("document.querySelector('#mining-submit-title').closest('section').innerText.includes('Snapshot #1002 selected')"),false,'Late handoff data never replaces another snapshot');
  const beforeReadOnly=calls.filter(c=>c.path.startsWith('/api/utility/snapshots/')).length;
  await session('Store Admin','/mining?view=setup&snapshotId=1002');await has('Saved Analyses');
  assert.equal(await enabled('Run Analysis'),false);
  assert.equal(calls.filter(c=>c.path.startsWith('/api/utility/snapshots/')).length,beforeReadOnly,'Store Admin never calls Merchandiser-only snapshot detail APIs');
  assert.equal(count('/api/mining/requests','POST'),posts);
  state.historyCount=null;
  checks.push('F03 success to F05 exact authorized snapshot selection, no fallback or automatic mining, confirmation retained, pending submission lock/storage, explicit retry, stale response and Store Admin protection');
}
async function weightFormulaLayoutChecks() {
  const section="document.querySelector('#f03-weight-formula').closest('section')";
  assert.deepEqual(await evaluate("[..."+section+".querySelectorAll('h3')].map(e=>e.innerText)"),['Overall Weight','Expiry or stock','Seasonal Priority']);
  assert.deepEqual(await evaluate("[..."+section+".querySelectorAll('dl')].map(dl=>[...dl.querySelectorAll('dd')].map(e=>e.innerText))"),[['Product Weight','Priority Strength'],['Expiry or Stock Importance','Expiry Risk or Stock Priority'],['Season Importance','Season Priority']]);
  for(const width of [1440,1024,820,640,390,320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate("(()=>{const s="+section+",f=s.querySelector('p[aria-label]'),g=s.querySelector('[data-weight-variables]'),style=getComputedStyle(s),r=s.getBoundingClientRect();return style.backgroundColor==='rgb(244, 247, 242)'&&style.borderTopColor==='rgb(220, 229, 220)'&&getComputedStyle(f).justifyContent==='center'&&parseFloat(getComputedStyle(f).borderBottomWidth)===1&&parseFloat(getComputedStyle(s.lastElementChild).borderTopWidth)===1&&getComputedStyle(g).gridTemplateColumns.trim().split(/\\s+/).length===(innerWidth<1024?1:3)&&s.scrollWidth<=s.clientWidth+1&&[...s.querySelectorAll('dt,dd')].every(e=>e.getBoundingClientRect().right<=r.right)&&!s.querySelector('svg')})()"),true,'Balanced responsive formula groups and subtle dividers at '+width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
}
async function confirmationLayoutChecks() {
  await confirmationOpen();
  await has('Review your selected dates before creating a snapshot.');
  await has('The snapshot will use your saved weight settings and selected sales period. Once created, its data will remain unchanged.');
  const dialog="document.querySelector('dialog[open][aria-label=\"Create Snapshot\"]')";
  assert.equal(await evaluate(dialog+".querySelectorAll('header svg.lucide-clipboard-check').length"),1);
  assert.equal(await evaluate(dialog+".querySelector('[data-snapshot-confirmation-dates]').children.length"),2);
  assert.equal(await evaluate(dialog+".querySelector('[data-snapshot-confirmation-dates]').innerText.includes('Today')"),false);
  assert.equal(await evaluate(dialog+".querySelector('[data-snapshot-confirmation-dates]').querySelectorAll('svg').length"),0,'Confirmation dates have no calendar icons');
  for(const width of [1440,820,390,320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate("(()=>{const d="+dialog+",r=d.getBoundingClientRect(),p=d.querySelector('[data-snapshot-confirmation-dates]'),period=d.querySelector('[data-confirmation-sales-period]'),buttons=[...d.querySelectorAll('footer button')],footer=d.querySelector('footer'),ranges=document.createRange();ranges.selectNodeContents(period);return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1&&getComputedStyle(p).backgroundColor==='rgb(238, 245, 240)'&&(parseFloat(getComputedStyle(p.children[1]).borderTopWidth)===1||parseFloat(getComputedStyle(p.children[0]).borderBottomWidth)===1)&&buttons.map(b=>b.innerText).join('|')==='Cancel|Create Snapshot'&&Math.abs(buttons[0].getBoundingClientRect().height-buttons[1].getBoundingClientRect().height)<1&&buttons.every(b=>b.getBoundingClientRect().height===44)&&['flex-end','flow-end'].includes(getComputedStyle(footer).justifyContent)&&(innerWidth<640||new Set([...ranges.getClientRects()].map(x=>x.top)).size===1)})()"),true,'Compact system-style confirmation with one dates panel, single-line desktop range and equal right-aligned actions at '+width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
}
async function savedSettingsLayout() {
  assert.equal(await evaluate("(()=>{const dl=document.querySelector('dialog[open] [data-saved-weight-settings]');return !!dl&&getComputedStyle(dl).gridTemplateColumns.trim().split(/\\s+/).length===(innerWidth<640?1:2)})()"),true,'Saved Weight Settings use two balanced columns and stack on mobile');
}
async function expandSnapshotWarnings() {
  await until("Boolean(document.querySelector('[data-snapshot-warnings]'))", 'Snapshot warning summary');
  assert.equal(await evaluate("document.querySelector('[data-snapshot-warnings]').open"),false,'Warnings are collapsed initially');
  await evaluate("document.querySelector('[data-snapshot-warnings] > summary').click()");
}
async function openSeason(name) { await aria((fixtureRole === 'Store Admin' ? 'View ' : 'Edit ') + name); await has('Season Details'); }
async function storeAdminChecks() {
  const before=calls.length;
  await session('Store Admin','/f03/configuration');await has('Read-only saved importance.');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('nav[aria-label=\"Utility Planner tabs\"] button')].map(e=>e.innerText)"),['Weight Settings','Seasons','Product Weights','Snapshots']);
  assert.equal(await enabled('Save Settings'),false);
  assert.equal(await evaluate("[...document.querySelectorAll('form input')].every(e=>e.matches(':disabled'))"),true);
  await evaluate("document.querySelector('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))");
  await tab('Seasons');await has('Holiday');assert.equal(await enabled('Add Season'),false);
  await openSeason('Holiday');await has('Assigned Products');assert.equal(await enabled('Assign Product'),false);
  assert.equal(await evaluate("document.querySelector('[data-season-identity]').querySelectorAll('button').length"),0);
  await click('Close');
  const scoreCount=calls.filter(c=>/\/products\/\d+\/scores$/.test(c.path)).length;
  await tab('Product Weights');await has('Product 001');
  assert.equal(await evaluate("[...document.querySelectorAll('table[aria-label=\"Product priorities catalog\"] thead th')].every(e=>e.querySelectorAll('button').length<=1&&getComputedStyle(e).fontSize==='13px')"),true,'Store Admin shares single-action readable headers');
  assert.equal(calls.filter(c=>/\/products\/\d+\/scores$/.test(c.path)).length,scoreCount,'Store Admin catalog does not preload scores');
  assert.equal(await evaluate("[...document.querySelectorAll('input[aria-label=\"Select product\"]')].some(e=>e.getClientRects().length)"),false);
  assert.equal(await evaluate("document.querySelector('table[aria-label=\"Product priorities catalog\"]').tBodies[0].rows.length"),10);
  await aria('Sort by Stock');await pageNext('products');await has('Page 2 of 13');
  await openProduct(1);await has('Readiness');await productImageReadOnly('Store Admin');
  const priorities="document.querySelector('dialog[open][aria-label=\"Product Priority Details\"]')";
  assert.equal(await evaluate(priorities+".innerText.includes('Manage Seasons')"),false);
  assert.equal(await evaluate(priorities+".querySelectorAll('input,select,textarea,form').length"),0);
  await click('Refresh Weights');await has('Readiness');
  await key('Escape');await until('!'+priorities,'Read-only priorities Escape');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'View Details for Product 001 (SKU-1)');
  const originals=['Product 1: MISSING_PUSH_DAY','Product 1: MISSING_PUSH_DAY','MISSING_PUSH_DAY','Other original evidence'];
  state.historyCount=6;state.historyWarnings={6:originals,5:['MISSING_PUSH_DAY']};
  await tab('Snapshots');await has('Snapshot #6');
  const list="(innerWidth>=1024?document.querySelector('table[aria-label=\"Saved snapshots\"] tbody'):document.querySelector('ul[aria-label=\"Saved snapshots\"]'))";
  const history="[...document.querySelectorAll('section')].find(s=>s.querySelector('h2')?.innerText==='Saved Snapshots')";
  assert.equal(await enabled('Create Snapshot'),false);assert.equal(await enabled('Preview'),false);
  assert.equal(await evaluate(history+".innerText.includes('Details require Merchandiser access')"),false);
  assert.equal(await evaluate(history+".innerText.toLowerCase().includes('analysis date')&&"+history+".innerText.toLowerCase().includes('total weighted utility')&&!/Created At|Scoring Version|View Warnings/i.test("+history+'.innerText)'),true);
  const beforeDetails=calls.length;
  await aria('View Details for Snapshot #6');await has('Saved Weight Settings');await has('4 warnings');
  const metadata="document.querySelector('dialog[open][aria-label=\"Snapshot #6 Details\"]')";
  assert.equal(await evaluate('location.pathname'),'/f03/snapshots');
  assert.equal(await evaluate(metadata+".querySelectorAll('table,form,input').length"),0);
  assert.equal(await evaluate(metadata+".innerText.includes('Snapshot Matrix')"),false);
  assert.equal(await evaluate(metadata+".querySelectorAll('pre').length"),0,'Store Admin sees labeled saved settings without raw JSON');
  assert.equal(await evaluate(metadata+".textContent.includes('Expiry Importance')&&"+metadata+".textContent.includes('Saved Weight Settings')"),true);
  const savedSettings = snapshot(6).configuration.config;
  assert.deepEqual(await evaluate('Object.fromEntries([...'+metadata+".querySelectorAll('dt')].filter(e=>['Expiry Importance','Season Importance','Priority Strength','Sales Window (days)'].includes(e.textContent)).map(e=>[e.textContent,e.nextElementSibling.textContent]))"),{'Expiry Importance':String(savedSettings.alpha*100)+'%','Season Importance':String(savedSettings.beta*100)+'%','Priority Strength':String(savedSettings.lambda),'Sales Window (days)':String(savedSettings.salesWindowDays)});
  await expandSnapshotWarnings();await has('Other original evidence');await has('Repeated 2 times');assert.deepEqual(state.historyWarnings[6],originals,'Saved warning evidence remains unchanged');
  await has('05/11/2026 09:00');
  assert.equal(calls.slice(beforeDetails).some(c=>/^\/api\/utility\/snapshots\//.test(c.path)),false,'Metadata Details never calls restricted endpoints');
  await evaluate(metadata+".querySelector('button[aria-label=\"Close dialog\"]').focus()");await key('Tab',8);assert.equal(await evaluate('document.activeElement.innerText'),'Close');await key('Tab');assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'Close dialog');
  for(const width of [1440,820,390,320]){
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate(`(()=>{const d=${metadata},r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1})()`),true,'Read-only metadata modal fits '+width);
    await savedSettingsLayout();
  }
  await key('Escape');await until('!'+metadata,'Metadata Escape');assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'View Details for Snapshot #6');
  for(const width of [1280,1440,820,390,320]){
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,'Shared Store Admin cards fit '+width);
    assert.equal(await evaluate(`(()=>{const r=${list}.children[0],b=r.querySelector('button').getBoundingClientRect(),box=r.getBoundingClientRect();return b.right<=box.right&&b.left>=box.left&&(innerWidth>=1024?r.children.length===6&&r.children[2].getBoundingClientRect().width>0:r.querySelector('.f03-snapshot-metrics').getBoundingClientRect().width>0)})()`),true);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  state.historyCount=1;state.historyOverrides={1:{configuration:null}};await click('Refresh Snapshots');await has('Snapshot #1');
  await until(list+'.children.length===1','Single saved metadata row');
  assert.equal(await evaluate(history+".querySelectorAll('nav').length"),0);
  await aria('View Details for Snapshot #1');await has('Saved settings are not available');assert.equal(await evaluate("Boolean(document.querySelector('dialog[open] [data-snapshot-warnings]'))"),false);await click('Close');
  state.historyOverrides={};state.historyCount=0;await click('Refresh Snapshots');await has('No saved snapshots yet');
  assert.equal(await evaluate(history+".innerText.includes('Calculate a Preview')"),false);
  state.historyCount=21;await click('Refresh Snapshots');await has('Snapshot #21');await pageNext('snapshots');await has('Page 2 of 2');await click('Refresh Snapshots');await has('Page 2 of 2');
  await aria('View Details for Snapshot #1');await has('Saved Weight Settings');
  await evaluate("history.pushState({},'', '/f03/configuration');window.dispatchEvent(new PopStateEvent('popstate'))");await has('Read-only saved importance.');await until("!document.querySelector('dialog[open]')",'Metadata closes on navigation');
  assert.equal(calls.slice(before).some(c=>c.path.startsWith('/api/utility/')&&c.method!=='GET'),false,'Store Admin never mutates F03');
  assert.equal(calls.slice(before).some(c=>/^\/api\/utility\/snapshots\//.test(c.path)),false,'Store Admin never reads forbidden Snapshot/Matrix routes');
  state.historyCount=null;state.historyWarnings={};
  checks.push('Store Admin: shared catalog/modal and four tabs; read-only settings/Season/weights; no F03 writes or restricted Snapshot/Matrix GET; list-only Details preserves saved config/warnings, no raw JSON or fake Matrix; focus/Escape/close, refresh, zero/one/multiple pages and responsive cards/modal');
}
async function pageNext(label) { const expr = "[...document.querySelectorAll('nav[aria-label=" + JSON.stringify(label + ' pagination') + "] button')].find(b=>b.innerText==='Next'&&b.getClientRects().length&&!b.disabled)"; await until('Boolean(' + expr + ')', 'Next ' + label); await evaluate(expr + '.click()'); }
async function session(role, path = '/f03/configuration', pending = null) {
  fixtureRole = role;
  if (initId) await cdp.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: initId });
  let source = "localStorage.clear();sessionStorage.clear();document.cookie='PASPM-CSRF=" + (role ? 'fixture-csrf; path=/' : '; Max-Age=0; path=/') + "';";
  if(pending)source+='sessionStorage.setItem("paspm:f05:efim:v3:Merchandiser:usr-12:store:1",'+JSON.stringify(JSON.stringify(pending))+');';
  // Move calendar time only; keep elapsed session/idle time real during multi-day date checks.
  if (fixtureNow) source += "{const NativeDate=Date;window.__f03Clock={value:"+Date.parse(fixtureNow)+",at:performance.now()};window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[window.__f03Clock.value+performance.now()-window.__f03Clock.at]))}static now(){return NativeDate.now()}};}";
  initId = (await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
  await cdp.call('Page.navigate', { url: origin + path });
}
async function capture(name) { if (!artifacts) return; await cdp.call('Page.bringToFront'); await evaluate('window.scrollTo(0,0)'); await sleep(100); const shot = await cdp.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !(await evaluate('Boolean(document.querySelector("dialog[open]"))')) }); writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64')); }
async function captureCreate(name) { if (!artifacts) return; const rect = await evaluate("(()=>{const r=document.querySelector('[data-create-snapshot]').closest('section').getBoundingClientRect();return {x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()"); const shot=await cdp.call('Page.captureScreenshot',{format:'png',clip:rect,captureBeyondViewport:true});writeFileSync(join(artifacts,name+'.png'),Buffer.from(shot.data,'base64')); }
async function key(key, modifiers = 0) { const windowsVirtualKeyCode = key === 'Tab' ? 9 : key === 'Escape' ? 27 : key === 'ArrowUp' ? 38 : key === 'ArrowDown' ? 40 : 0; await cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key, modifiers, windowsVirtualKeyCode }); await cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key, modifiers, windowsVirtualKeyCode }); }
const count = (path, method) => calls.filter(c => c.path === path && (!method || c.method === method)).length;
Object.assign(state, { historyCount: null, historyWarnings: {}, historyDelay: 0, historyOverrides: {} });
const savedSnapshot = id => ({ ...snapshot(id), ...state.historyOverrides[id], warnings: state.historyWarnings[id] || [] });

async function savedSnapshotUiChecks() {
  state.config = structuredClone(configView);
  const snapshotPosts = count('/api/utility/snapshots', 'POST');
  await session('Merchandiser'); await has('Save Settings');
  await input('Sales Window', '31'); await tab('Snapshots'); await has('Save your changes in Weight Settings');
  assert.equal(await enabled('Create Snapshot'), false); assert.equal(await enabled('Preview Results'), false);
  state.configDelay=500;await tab('Weight Settings'); await click('Save Settings');await tab('Snapshots');
  assert.equal(await enabled('Create Snapshot'),false,'Saving settings blocks creation');assert.equal(await enabled('Preview Results'),false);
  await sleep(550);state.configDelay=0;
  await tab('Snapshots'); await until(buttons + ".some(b=>b.innerText.trim()==='Create Snapshot'&&!b.disabled)", 'Saved settings enable direct creation');
  const beforeDateEdit=count('/api/utility/snapshots','POST');
  await input('Start Date','2026-11-01');
  await input('End Date','2026-11-06');
  assert.equal(await enabled('Create Snapshot'),true);
  assert.equal(count('/api/utility/snapshots','POST'),beforeDateEdit,'Editing dates never writes');
  assert.equal(count('/api/utility/preview','POST'),0,'Saved settings and date changes never request Preview');
  state.config = structuredClone(configView);
  checks.push('Saved/unsaved Weight Settings gate direct creation; date edits and saving never request Preview');

  state.historyCount = 1;
  await session('Merchandiser', '/f03/snapshots'); await has('Snapshot #1');
  const list = "(innerWidth>=1024?document.querySelector('table[aria-label=\"Saved snapshots\"] tbody'):document.querySelector('ul[aria-label=\"Saved snapshots\"]'))";
  const history = "[...document.querySelectorAll('section')].find(s=>s.querySelector('h2')?.innerText==='Saved Snapshots')";
  assert.equal(await evaluate(history + ".querySelectorAll('table').length"), 1);
  assert.equal(await evaluate(list + '.children.length'), 1);
  assert.equal(await evaluate(list + '.querySelectorAll("tr").length'), 1);
  assert.equal(await evaluate("/Analysis Date/.test(" + history + '.innerText)&&/Total Weighted Utility/.test(' + history + '.innerText)&&!/Created at|Scoring Version/i.test(' + history + '.innerText)'), true);
  assert.equal(await evaluate(history + ".querySelectorAll('nav').length"), 0);
  assert.equal(await evaluate(history + ".innerText.includes('0 warnings')"), false);
  const rowsBefore = await evaluate(list + '.innerText');
  const widthsBefore = await evaluate('[...' + list + '.children[0].children].map(c=>c.getBoundingClientRect().width)');
  state.historyDelay = 400; await click('Refresh Snapshots');
  await until(history + ".querySelector('[aria-busy=true]')!==null", 'History refreshing');
  assert.equal(await evaluate(list + '.innerText'), rowsBefore, 'Refresh retains saved rows');
  assert.deepEqual(await evaluate('[...' + list + '.children[0].children].map(c=>c.getBoundingClientRect().width)'), widthsBefore);
  assert.equal(await evaluate(list + '.querySelector("button").disabled'), true);
  await until(history + ".querySelector('[aria-busy=true]')===null", 'History refreshed'); state.historyDelay = 0;
  assert.equal(await evaluate(list + '.innerText'), rowsBefore);

  const originals = ['Product 1: MISSING_PUSH_DAY', 'Product 1: MISSING_PUSH_DAY', 'MISSING_PUSH_DAY', 'Product 2: MISSING_PUSH_DAY', 'Product 2: MISSING_PUSH_DAY', 'Product 2: MISSING_PUSH_DAY', 'Unmapped warning with original evidence', 'Product 1: MISSING_PUSH_DAY'];
  state.historyCount = 6; state.historyWarnings = { 6: originals, 5: ['MISSING_PUSH_DAY'] };
  await click('Refresh Snapshots'); await has('Snapshot #6');
  for (const width of [1280, 1366, 1440, 1920]) {
    await cdp.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate(`(()=>{const l=${list},t=l.closest('table'),r=l.rows[0],cells=[...r.children],b=r.querySelector('button').getBoundingClientRect(),box=t.getBoundingClientRect(),h=${history},title=h.querySelector('h2').getBoundingClientRect(),refresh=[...h.querySelectorAll('button')].find(e=>e.innerText==='Refresh Snapshots').getBoundingClientRect();return t.getClientRects().length>0&&l.rows.length===6&&cells.length===6&&cells[0].innerText==='Snapshot #6'&&cells[4].innerText.includes('READY')&&cells[4].innerText.includes('8 warnings')&&getComputedStyle(cells[4].querySelector('.f03-snapshot-warning')).backgroundColor!=='rgba(0, 0, 0, 0)'&&cells[5].querySelectorAll('button').length===1&&b.right<=box.right&&box.right<=innerWidth&&getComputedStyle(t).tableLayout==='fixed'&&Math.abs(title.top-refresh.top)<5&&refresh.left>title.right})()`),true,'Full-width saved Snapshot table with visible Details at '+width);
    assert.deepEqual(await evaluate("[...document.querySelector('table[aria-label=\"Saved snapshots\"]').tHead.rows[0].cells].map(c=>c.innerText)"),['Snapshot','Sales Period','Analysis Date','Total Weighted Utility','Status','Actions']);
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
  }
  assert.equal(await evaluate(history + ".innerText.includes('View Warnings')"), false);
  assert.equal(await evaluate(list + ".children[1].innerText.includes('1 warning')"), true);
  assert.equal(await evaluate(list + ".children[2].innerText.includes('warning')"), false);
  for (const width of [960, 820, 640, 390, 320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
    assert.equal(await evaluate(`(()=>{const l=${list},r=l.children[0],b=r.querySelector('button').getBoundingClientRect(),box=r.getBoundingClientRect(),s=r.querySelector('.f03-snapshot-status').getBoundingClientRect(),w=r.querySelector('.f03-snapshot-warning').getBoundingClientRect(),heights=[...l.children].map(e=>e.getBoundingClientRect().height),h=${history},refresh=[...h.querySelectorAll('button')].find(e=>e.innerText==='Refresh Snapshots').getBoundingClientRect();return l.getClientRects().length>0&&l.children.length===6&&r.innerText.includes('8 warnings')&&b.left>=box.left&&b.right<=box.right&&s.right<=box.right&&(innerWidth>=640?s.right<=w.left&&w.right<=b.left:s.bottom<=w.top&&w.right<=b.left)&&Math.max(...heights)-Math.min(...heights)<1&&refresh.right<=h.getBoundingClientRect().right&&r.querySelectorAll('button').length===1})()`), true, 'Responsive card without duplicate actions at ' + width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await cdp.call('Page.bringToFront');
  await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  await evaluate("[...document.querySelectorAll('button[aria-label=\"View Details for Snapshot #6\"]')].find(b=>b.getClientRects().length).focus()");
  await until("document.activeElement.getAttribute('aria-label')==='View Details for Snapshot #6'", 'Details keyboard focus');
  await cdp.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await has('Snapshot Warnings'); await expandSnapshotWarnings(); await has('Product 001'); await has('Repeated 3 times');
  assert.deepEqual(await evaluate("Object.fromEntries([...document.querySelector('[data-snapshot-details]').querySelectorAll('dt')].filter(e=>['Analysis Date','Total Weighted Utility','Created At'].includes(e.innerText)).map(e=>[e.innerText,e.nextElementSibling.innerText]))"), {'Analysis Date':'05/11/2026','Total Weighted Utility':'242.35554','Created At':'05/11/2026 09:00'});
  assert.equal(await evaluate('location.search'), '?id=6');
  const warnings = "document.querySelector('[data-snapshot-warnings]')";
  assert.equal(await evaluate(warnings + ".querySelectorAll('pre').length"), 0, 'No raw warning JSON in Merchandiser details');
  assert.equal(await evaluate("/Technical Details|Matrix Hash|Source Hash|Original warnings/.test(document.querySelector('main').textContent)"), false, 'No technical dumps in Merchandiser Snapshot Details');
  assert.equal(await evaluate("document.querySelector('dialog[open] header').innerText.includes('READY')"),true,'Warnings never change the actual status');
  assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), true);
  await click('Close'); await has('Snapshot #6');
  await aria('View Details for Snapshot #5'); await has('1 warning');
  await click('Close'); await has('Snapshot #4');
  await aria('View Details for Snapshot #4'); await has('Saved Weight Settings');assert.equal(await evaluate("Boolean(document.querySelector('dialog[open] [data-snapshot-warnings]'))"),false,'No empty warning section');
  await click('Close'); await has('Snapshot #6');
  state.historyCount = 0; await click('Refresh Snapshots'); await has('No saved snapshots yet');
  assert.equal(await evaluate(history + ".querySelectorAll('nav').length"), 0);
  state.historyCount = 21; await click('Refresh Snapshots'); await has('Snapshot #21'); await pageNext('snapshots'); await has('Page 2 of 2');
  await has('Snapshot #1'); assert.equal(await evaluate(list + '.children.length'), 1);
  await click('Refresh Snapshots'); await has('Page 2 of 2');
  assert.equal(count('/api/utility/snapshots', 'POST'), snapshotPosts, 'History, details and refresh never create snapshots');
  state.historyCount = null; state.historyWarnings = {};
  checks.push('Desktop Snapshot table and responsive mobile cards: identity/period, right-aligned independent status plus amber 0/1/8 warnings and View Details; uniform row heights and gaps; Analysis Date and Total Weighted Utility in shared cards, Created At and full original warnings only in Details; keyboard/mouse routes, stable refresh, empty/single/multiple pages; desktop 1280/1366/1440/1920 and responsive 960/820/640/390/320');
}
async function calendarWorkflowChecks() {
  fixtureNow='2026-11-30T03:00:00Z';state.config=structuredClone(configView);state.createId=944;
  await session('Merchandiser','/f03/snapshots');await has('Utility Snapshots');
  await until(buttons+".some(b=>b.innerText.trim()==='Create Snapshot'&&!b.disabled)",'Saved settings for calendar checks');
  const dates=()=>evaluate("[document.querySelector('input[aria-label=\"Start Date\"]').value,document.querySelector('input[aria-label=\"End Date\"]').value,document.querySelector('[data-analysis-date]').dataset.analysisDate]");
  const setClock=async value=>evaluate('window.__f03Clock={value:'+Date.parse(value)+',at:performance.now()}');
  assert.deepEqual(await dates(),['01/11/2026','30/11/2026','2026-11-30']);
  assert.equal(await evaluate("document.querySelectorAll('input[aria-label=\"Analysis Date\"],button[aria-label=\"Open calendar for Analysis Date\"]').length"),0);
  await has('Today');await has("Product priorities are based on today's expiry risks, stock priorities and active seasons.");
  for(const width of [1440,820,390,320]) {
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate("(()=>{const f=document.querySelector('[data-create-snapshot] form'),s=f.querySelector('fieldset'),a=f.querySelector('[data-analysis-date]'),r=s.getBoundingClientRect(),t=a.getBoundingClientRect(),start=s.querySelector('input[aria-label=\"Start Date\"]').getBoundingClientRect(),end=s.querySelector('input[aria-label=\"End Date\"]').getBoundingClientRect(),heading=s.querySelector('h3').getBoundingClientRect(),shortcut=s.querySelector('button').getBoundingClientRect();return Math.abs(r.width-t.width)<1&&r.bottom<t.top&&document.documentElement.scrollWidth<=innerWidth+1&&(innerWidth<640||(Math.abs(start.width-end.width)<1&&Math.abs(start.top-end.top)<1&&Math.abs(heading.top-shortcut.top)<12))})()"),true,'Full-width period, equal columns, heading shortcuts and compact date panel at '+width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await click('Last 7 days');assert.deepEqual(await dates(),['24/11/2026','30/11/2026','2026-11-30']);
  await click('Last month');assert.deepEqual(await dates(),['01/10/2026','31/10/2026','2026-11-30']);
  await click('Last 30 days');assert.deepEqual(await dates(),['01/11/2026','30/11/2026','2026-11-30']);
  await input('Start Date','2026-10-02');await input('End Date','2026-10-20');
  const before=count('/api/utility/snapshots','POST');await click('Create Snapshot');await confirmationOpen();
  await setClock('2026-11-30T17:00:00Z');await confirmSnapshot();await has("Review today's Analysis Date and confirm again");
  assert.equal(count('/api/utility/snapshots','POST'),before,'Midnight requires a new confirmation');
  assert.equal(await evaluate("document.querySelector('dialog[open]').innerText.includes('01/12/2026')"),true);
  assert.deepEqual(await dates(),['02/10/2026','20/10/2026','2026-12-01']);
  await confirmSnapshot();await snapshotCreated(944);
  assert.equal(count('/api/utility/snapshots','POST'),before+1);
  assert.deepEqual(JSON.parse(calls.findLast(c=>c.path==='/api/utility/snapshots'&&c.method==='POST').body),{rangeStart:'2026-10-02',rangeEnd:'2026-10-20',asOfDate:'2026-12-01'});
  await click('Create Another Snapshot');await click('Create Snapshot');await confirmationOpen();await setClock('2026-12-01T16:59:59.700Z');await evaluate("window.dispatchEvent(new Event('focus'))");
  await until("document.querySelector('[data-analysis-date]')?.dataset.analysisDate==='2026-12-02'",'Timer updates Store-local today');
  assert.equal(await evaluate("document.querySelector('dialog[open] [data-snapshot-confirmation-dates] time').dateTime"),'2026-12-01','Confirmation retains the reviewed date until reconfirmed');
  await confirmSnapshot();await has("Review today's Analysis Date and confirm again");
  assert.equal(await evaluate("document.querySelector('dialog[open] [data-snapshot-confirmation-dates] time').dateTime"),'2026-12-02','Reconfirmation displays the current Store-local date');
  assert.equal(count('/api/utility/snapshots','POST'),before+1,'Midnight reconfirmation does not send a request');await click('Cancel');
  await setClock('2026-12-02T17:00:00Z');await click('Create Snapshot');await confirmationOpen();
  assert.equal(await evaluate("document.querySelector('dialog[open]').innerText.includes('03/12/2026')"),true,'Opening confirmation rechecks today without a focus event');
  await click('Cancel');assert.equal(count('/api/utility/snapshots','POST'),before+1);
  await click('Create Snapshot');await confirmationOpen();
  await evaluate("window.dispatchEvent(new StorageEvent('storage',{key:'paspm_session_coordination'}))");
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"),true,'Session cooldown metadata preserves the confirmation');
  await evaluate("window.dispatchEvent(new StorageEvent('storage',{key:'paspm_saved_settings'}))");
  await until("!document.querySelector('dialog[open]')",'Changed saved inputs dismiss a stale confirmation');
  assert.equal(count('/api/utility/snapshots','POST'),before+1);
  await click('Refresh Snapshots');await has('Snapshot #944');assert.equal(state.lastCreatedSnapshot.asOfDate,'2026-12-01');
  assert.equal(count('/api/utility/preview','POST'),0);
  fixtureNow=null;state.createId=122;
  checks.push('Store-local defaults/shortcuts, full-width dates, read-only Today, midnight timer and reconfirmation, saved-settings invalidation, immutable history and no Preview requests');
}
const categories = [{id:1,name:'Dairy',status:'ACTIVE'}, {id:2,name:'Seasonal',status:'INACTIVE'}];
const product = id => ({ id, name: `Product ${String(id).padStart(3, '0')}`, sku: 'SKU-' + id, unit: 'EA', requiresExpiry: id % 2 === 1, category: categories[(id - 1) % 2], sellingPrice: 20, costPrice: 10, status: id % 3 === 0 ? 'INACTIVE' : 'ACTIVE', stockQuantity: id * 3, imageUrl: id === 1 ? '/api/public/products/1/images/fixture.png' : null });
Object.assign(state, { productError:false, categoryError:false, scoreError:false, wrongScore:false, productDelay:0 });
async function paused({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  calls.push({ path, method, query: url.search, body: request.postData, role: fixtureRole });
  const page = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('pageSize') || 20), payload = request.postData ? JSON.parse(request.postData) : undefined;
  let body, code = 200, emptyBody = false;
  try {
    if (path === '/api/public/products/1/images/fixture.png') { await cdp.call('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: samplePngBase64 }); return; }
    if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 };
    else if (path === '/api/auth/refresh') body = { accessToken: 'browser-test-only-token', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
    else if (path === '/api/auth/me') body = { userId: fixtureRole === 'System Admin' ? 1 : 12, name: 'Fixture User', email: 'fixture@example.invalid', roleCode: ({ 'System Admin': 'SYSTEM_ADMIN', 'Store Admin': 'STORE_ADMIN', Merchandiser: 'MERCHANDISER', 'End-Customer': 'END_CUSTOMER' })[fixtureRole], storeId: fixtureRole === 'System Admin' ? null : 1, status: 'ACTIVE', emailVerified: true };
    else if (method === 'GET' && path === '/api/store/profile') body = { industry: 'FOOD_BEVERAGE' };
    else if (path === '/api/utility/config') {
      if (method === 'PUT') { await sleep(state.configDelay || 0); if (state.configError) { code = 409; body = { error: 'Fixture configuration conflict' }; } else { state.config.config = { ...state.config.config, ...payload, version: state.config.config.version + 1 }; body = state.config; } } else if(state.configReadError){code=503;body={error:'Fixture settings read failed'};}else {body=structuredClone(state.config);await sleep(state.configReadDelay||0);}
    } else if (path === '/api/categories') { if(state.categoryError){code=503;body={error:'Fixture categories unavailable'};}else body=categories;
    } else if (path === '/api/products') {
      const search = (url.searchParams.get('search') || '').toLowerCase();
      const categoryId=Number(url.searchParams.get('categoryId')||0),status=url.searchParams.get('status'),sortBy=url.searchParams.get('sortBy')||'name',direction=url.searchParams.get('sortDirection')==='desc'?-1:1;
      const all = Array.from({ length: 121 }, (_, i) => product(i + 1)).filter(p => (!search || p.name.toLowerCase().includes(search) || p.sku.toLowerCase().includes(search))&&(!categoryId||p.category.id===categoryId)&&(!status||p.status===status));
      all.sort((a,b)=>{const x=sortBy==='category'?a.category.name:a[sortBy],y=sortBy==='category'?b.category.name:b[sortBy];return direction*(typeof x==='string'?x.localeCompare(y):Number(x)-Number(y))||a.id-b.id;});
      body = { content: all.slice(page * size, (page + 1) * size), page, pageSize: size, totalElements: all.length, totalPages: Math.ceil(all.length / size) };
      await sleep(state.productDelay);if(state.productError){code=503;body={error:'Fixture products unavailable'};}
    } else if (/^\/api\/products\/\d+$/.test(path)) { body=product(Number(path.split('/').at(-1)));if(state.catalogUnavailable){code=404;body={error:'Catalog label unavailable'};}
    } else if (path === '/api/utility/seasons' && method === 'GET') body = { items: state.seasons.slice(page * size, (page + 1) * size), page, pageSize: size, totalElements: state.seasons.length };
    else if (path === '/api/utility/seasons' && method === 'POST') {
      await sleep(state.seasonDelay);
      if (state.duplicate) { code = 409; body = { error: 'A season with this name already exists in the Store' }; }
      else { body = { ...season, ...payload, seasonId: 2, version: 1, productCount: 0 }; state.seasons.push(body); state.memberships.set(2, []); code = 201; }
    } else if (/^\/api\/utility\/seasons\/\d+$/.test(path)) {
      const id = Number(path.split('/').at(-1)), view = state.seasons.find(s => s.seasonId === id);
      if (method === 'PUT') {
        await sleep(state.seasonDelay);
        if (state.seasonConflict) { view.version++; code = 409; body = { error: 'Season was changed by another request; reload it' }; }
        else { assert.equal(payload.expectedVersion, view.version); Object.assign(view, payload, { version: view.version + 1 }); delete view.expectedVersion; body = view; }
      } else if (method === 'DELETE') {
        if (state.deleteConflict || view.productCount > 0) { code = 409; body = { error: 'Unassign every product before deleting the season' }; }
        else { state.seasons = state.seasons.filter(s => s.seasonId !== id); code = 204; emptyBody = true; }
      } else body = view;
    } else if (/^\/api\/utility\/seasons\/\d+\/products(?:\/\d+)?$/.test(path)) {
      const id = Number(path.split('/')[4]), members = state.memberships.get(id) || [], pid = Number(path.split('/')[6]);
      if (method === 'GET') body = { items: members.slice(page * size, (page + 1) * size), page, pageSize: size, totalElements: members.length };
      else if (state.assignError) { code = 404; body = { error: 'Product is unavailable in this store' }; }
      else if (method === 'PUT') { if (!members.some(p => p.productId === pid)) members.push({ ...product(pid), productId: pid, assignedBy: 12, assignedAt: '2026-11-05T02:00:00Z' }); state.memberships.set(id, members); code = state.assignExisting ? 200 : 201; emptyBody = true; }
      else { state.memberships.set(id, members.filter(p => p.productId !== pid)); code = 204; emptyBody = true; }
      state.seasons.find(s => s.seasonId === id).productCount = state.memberships.get(id).length;
    } else if (/^\/api\/utility\/products\/\d+\/scores$/.test(path) && method === 'GET') { const result = { ...structuredClone(state.scores), productId: state.wrongScore?999:Number(path.split('/')[4]) }; const scoreError=state.scoreError;await sleep(state.scoreDelay); body = result;if(scoreError){code=503;body={error:'Fixture priorities unavailable'};} }
    else if (path === '/api/utility/expiry-push-batches') {
      body = { items: [{ productId: Number(url.searchParams.get('productId') || 1), batchId: page + 1, pushDay: '2026-11-03', expiryDate: null, remainingQuantity: 12, daysToPush: -2 }], page, pageSize: size, totalElements: 21, asOfDate: url.searchParams.get('asOfDate') || '2026-11-05', timeZone: 'Asia/Ho_Chi_Minh', warnings: [] };
      if (state.expiryEmpty) body = { ...body, items: [], totalElements: 0 }; if (state.expiryError) { code = 503; body = { error: 'Fixture expiry unavailable' }; }
    } else if (path === '/api/utility/preview') {
      const result = { ...matrix(payload.page), ready: state.ready, warnings: [...state.warnings] };if(state.singleMatrix)Object.assign(result,{items:result.items.slice(0,2),page:0,totalElements:2,totalWeightedUtility:23.08148}); if (state.empty) Object.assign(result, { items: [], totalElements: 0, totalWeightedUtility: 0 });
      await sleep(state.previewDelay); body = result; if (state.previewError) { code = 409; body = { error: 'Priority Strength exceeds Lambda Policy' }; }
      if (state.emptyMatrix) Object.assign(body, { items: [], totalElements: 0, totalWeightedUtility: 0 });
      if (state.noData) { code = 400; body = { error: 'No eligible transaction items in the selected range' }; }
    } else if (path === '/api/utility/snapshots' && method === 'POST') {
      await sleep(state.createDelay);
      if (state.snapshotNoData) { code = 400; body = { error: 'No eligible transaction items in the selected range' }; } else if (state.snapshotError) { code = 503; body = { error: 'Fixture snapshot creation failed' }; } else { state.created = true; state.createdCount++; body = { ...snapshot(state.createId), ...payload, warnings:state.createWarnings||[], ...(state.snapshotTotal === null ? {} : { totalWeightedUtility: state.snapshotTotal }) }; state.lastCreatedSnapshot = body; code = 201; if (state.snapshotNetworkError) { await cdp.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionClosed' }); return; } }
    } else if (path === '/api/mining/snapshots') {
      await sleep(state.historyDelay);
      if (state.historyError) { code = 503; body = { error: 'Fixture history unavailable' }; } else { const count = state.historyEmpty ? 0 : state.historyCount ?? 121 + state.createdCount; body = { items: Array.from({ length: Math.max(0, Math.min(size, count - page * size)) }, (_, i) => state.historyCount === null && state.created && page === 0 && i === 0 ? state.lastCreatedSnapshot : savedSnapshot(count - page * size - i)), page, pageSize: size, totalElements: count }; }
    } else if (/^\/api\/utility\/snapshots\/\d+$/.test(path)) {
      body = Number(path.split('/').at(-1)) === state.lastCreatedSnapshot?.snapshotId ? state.lastCreatedSnapshot : savedSnapshot(Number(path.split('/').at(-1))); if (state.matrixMode !== 'W2') body.configuration = legacyMatrix(state.matrixMode).configuration;
      if (state.unsupported) body.configuration = { ...body.configuration, config: { ...body.configuration.config, scoringVersion: 'FUTURE_V9' } };
      if(state.handoffMissing){code=404;body={error:'Fixture unavailable snapshot'};}
      const handoffDelay=state.handoffDelay||0;await sleep(handoffDelay);
    } else if (/^\/api\/utility\/snapshots\/\d+\/matrix$/.test(path)) { body = state.matrixMode === 'W2' ? matrix(page) : legacyMatrix(state.matrixMode);if(state.matrixMany){const templates=body.items;body={...body,page,pageSize:size,totalElements:21,items:Array.from({length:Math.max(0,Math.min(size,21-page*size))},(_,i)=>({...templates[i%templates.length],transactionId:page*size+i+1}))};}body={...body,warnings:state.matrixWarnings||body.warnings};if(state.matrixLateTest&&path.includes('/snapshots/31/'))body={...body,items:body.items.map(row=>({...row,weightedUtility:'999999.123456'}))};const delayed=state.matrixDelay||0;await sleep(delayed); if(state.emptyMatrix)body={...body,items:[],totalElements:0,totalWeightedUtility:0}; if (state.forbiddenMatrix) { code = 403; body = { error: 'Forbidden matrix fixture' }; } }
    else if (path === '/api/mining/requests') body = { items: [], page, pageSize: size, totalElements: 0 };
    else if (path === '/api/system/utility/lambda-policy' && state.policyReadError && method === 'GET') { code = 503; body = { error: 'Fixture policy unavailable' }; }
    else if (path === '/api/system/utility/lambda-policy') { if (method === 'PUT') { state.config.lambdaPolicy = { ...state.config.lambdaPolicy, ...payload, version: state.config.lambdaPolicy.version + 1 }; } body = state.config.lambdaPolicy; }
    else if (path === '/api/transactions') body = { content: state.noTransactions ? [] : [{ transactionId: 1 }], page: 0, pageSize: 1, totalElements: state.noTransactions ? 0 : 5 };
    else { unexpected.push({ path, method }); code = 500; body = { error: 'Unexpected API blocked by fixtures' }; }
    await cdp.call('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], ...(emptyBody ? {} : { body: Buffer.from(precisionFixture ? JSON.stringify(body).replace(/("totalWeightedUtility":)[-\d.eE+]+/g,'$1'+'12345678901.123456').replace(/("expiryRisk":)[-\d.eE+]+/g,'$1'+'0.333333333333333333') : JSON.stringify(body)).toString('base64') }) });
  } catch (e) { if (!/Invalid InterceptionId|Invalid Fetch|No resource|closed/.test(e.message)) { errors.push(e.stack); try { await cdp.call('Fetch.fulfillRequest', { requestId, responseCode: 500 }); } catch {} } }
}
try {
  const end = Date.now() + 10000; while (!existsSync(join(profile, 'DevToolsActivePort')) && Date.now() < end) await sleep(100);
  const port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(), ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  cdp = new CDP(ws); cdp.on('Fetch.requestPaused', paused); cdp.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.exception?.description || e.exceptionDetails.text));
  await cdp.call('Page.enable'); await cdp.call('Runtime.enable'); await cdp.call('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*', requestStage: 'Request' }] });
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

  await settingsLoadingChecks();
  const validSavedConfig = structuredClone(state.config);
  state.config.config.alpha=0.8;state.config.config.beta=0.8;
  await session('Merchandiser');await has('Total allocation: 160%');await tab('Snapshots');
  assert.equal(await enabled('Create Snapshot'),false,'Saved settings must satisfy the original Weight v2 validation');
  assert.equal(await enabled('Preview Results'),false);
  state.config=validSavedConfig;
  await session('Merchandiser', '/f03/preview'); await has('Utility Snapshots');
  await until(buttons + ".some(b=>b.innerText.trim()==='Create Snapshot'&&!b.disabled)", 'Saved settings loaded');
  assert.equal(await evaluate('location.pathname'), '/f03/snapshots');
  assert.equal(await evaluate("document.querySelector('[data-create-snapshot]').dataset.state"), 'ready');
  const expectedToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()).split('-').reverse().join('/');
  assert.equal(await evaluate("document.querySelector('[data-analysis-date] time').innerText"), expectedToday);
  assert.equal(count('/api/utility/preview','POST'),0,'Opening Snapshots never calculates Preview automatically');
  const postsBeforePreviewNavigation = count('/api/utility/snapshots', 'POST');assert.equal(await evaluate("document.querySelector('[data-create-snapshot]').innerText.includes('Preview')"),false);
  assert.equal(count('/api/utility/snapshots', 'POST'), postsBeforePreviewNavigation);
  state.config.config.alpha=0.333333;state.config.config.beta=0.666667;
  await session('Merchandiser'); await has('Save Settings');await has('Saved importance uses finer precision'); await has('Saved allocation: Expiry or stock 0.333333; Seasons 0.666667.');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Expiry or Stock Importance\"]').value"),'0.3');
  assert.equal(count('/api/utility/config','PUT'),0,'loading must not rewrite the saved coefficients');
  await prioritySteppingChecks();
  await input('Priority Strength','0.4');await click('Save Settings');await has('Weight Settings saved');
  const preserved=JSON.parse(calls.findLast(c=>c.path==='/api/utility/config'&&c.method==='PUT').body);assert.equal(preserved.alpha,0.333333);assert.equal(preserved.beta,0.666667);

  assert.equal(await evaluate("document.querySelectorAll('nav[aria-label=\"Utility Planner tabs\"] button').length"), 4);
  await evaluate("(()=>{const e=document.querySelector('nav[aria-label=\"Utility Planner tabs\"] button');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));})()");
  assert.equal(await evaluate('document.activeElement.innerText'), 'Seasons');
  await input('Expiry or Stock Importance', '0.3'); assert.equal(await evaluate("document.querySelector('input[aria-label=\"Season Importance\"]').value"), '0.7');
  assert.deepEqual(await evaluate("['Expiry or Stock Importance','Season Importance','Sales Window'].map(label=>document.querySelector('input[aria-label=\"'+label+'\"]').step)"),['0.1','0.1','1']);
  await nativeSpin('Expiry or Stock Importance',1);assert.equal(await evaluate("document.querySelector('input[aria-label=\"Expiry or Stock Importance\"]').value"),'0.4');
  await nativeSpin('Expiry or Stock Importance',-1);assert.equal(await evaluate("document.querySelector('input[aria-label=\"Expiry or Stock Importance\"]').value"),'0.3');
  await nativeSpin('Season Importance',1);assert.equal(await evaluate("document.querySelector('input[aria-label=\"Season Importance\"]').value"),'0.8');
  await nativeSpin('Season Importance',-1);assert.equal(await evaluate("document.querySelector('input[aria-label=\"Season Importance\"]').value"),'0.7');
  await nativeSpin('Sales Window',1);assert.equal(await evaluate("document.querySelector('input[aria-label=\"Sales Window\"]').value"),'31');
  await nativeSpin('Sales Window',-1);assert.equal(await evaluate("document.querySelector('input[aria-label=\"Sales Window\"]').value"),'30');
  await input('Priority Strength', '0.500001'); assert.equal(await enabled('Save Settings'), false);
  await input('Priority Strength', '0.3'); await input('Sales Window', '366'); assert.equal(await enabled('Save Settings'), false);
  await input('Sales Window', '30'); state.configError = true; await click('Save Settings'); await has('The saved information changed');assert.equal(await evaluate("[...document.querySelectorAll('main button')].some(b=>b.getClientRects().length&&b.innerText==='Retry Settings')"),false,'A failed save never offers a reload that could discard the draft'); assert.equal(await evaluate("document.querySelector('input[aria-label=\"Expiry or Stock Importance\"]').value"), '0.3');
  state.configError = false; await click('Save Settings'); await has('Weight Settings saved');
  assert.deepEqual(Object.keys(JSON.parse(calls.findLast(c => c.path === '/api/utility/config' && c.method === 'PUT').body)).sort(), ['alpha', 'beta', 'lambda', 'salesWindowDays']);
  await capture('configuration-1440'); checks.push('W2 config exact complement, validation, preserved failed draft, four-field PUT');
  state.config.lambdaValid = false; state.config.config.lambda = 0.7; await loadSettingsFixture(); await has('The saved Priority Strength exceeds the allowed range');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').value"), '0.7');
  state.config.lambdaValid = true; state.config.config.lambda = 0.3; await loadSettingsFixture(); await until("document.querySelector('input[aria-label=\"Priority Strength\"]')?.value==='0.3'",'Valid saved strength reloaded');
  assert.equal(await evaluate(visible + ".includes('The saved Priority Strength exceeds the allowed range')"),false,'Irrelevant saved-config warning is removed');
  await has('How Product Weights Work');
  await weightFormulaLayoutChecks();
  assert.equal(await evaluate("document.querySelectorAll('#f03-weight-formula').length===1&&document.querySelector('#f03-weight-formula').getBoundingClientRect().top<document.querySelector('form').getBoundingClientRect().top"),true,'Formula is shown once above Relative Importance');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Priority Strength\"]').closest('label').innerText.includes('Allowed Priority Strength')"),true);

  await tab('Seasons'); await has('Holiday');
  assert.equal(await evaluate("document.querySelectorAll('dialog[open]').length"), 0);
  assert.equal(await evaluate("(()=>{const h=document.querySelector('[data-season-header]'),r=h.getBoundingClientRect(),bs=[...h.querySelectorAll('button')].map(b=>b.getBoundingClientRect());return bs.length===2&&Math.abs(bs[0].top-bs[1].top)<1&&Math.abs(bs[0].height-bs[1].height)<1&&bs[0].top<r.top+16&&bs[1].right<=r.right+1})()"), true, 'Header actions align on the desktop title row');
  assert.equal(await evaluate(visible + ".includes('Status uses Store time')"), false);
  assert.equal(await evaluate("(()=>{const rows=[...document.querySelectorAll('.f03-season-list > li')];return rows.length===1&&rows.every(r=>{const bs=[...r.querySelectorAll('button')];return bs.length===1&&bs[0].innerText==='Edit'&&!bs[0].querySelector('svg')})})()"), true);
  assert.equal(await evaluate("(()=>{const row=document.querySelector('.f03-season-list-row'),meta=row.querySelector('.f03-season-list-meta');return !document.querySelector('section[aria-label=\"Seasons list\"] table')&&meta.children.length===3&&meta.innerText.includes('Priority: 0.8')&&meta.innerText.includes('0 products')&&!meta.innerText.includes('Version')&&[...meta.children].every(e=>getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(e).borderWidth==='0px')&&parseFloat(getComputedStyle(meta).fontSize)<parseFloat(getComputedStyle(row.querySelector('h2')).fontSize)})()"), true, 'Compact metadata is labelled, secondary and unboxed');
  assert.equal(await evaluate("document.querySelector('section[aria-label=\"Seasons list\"]').querySelectorAll('nav').length"), 0, 'One page has no disabled pagination controls');
  const listWrites = () => calls.filter(c => c.path.startsWith('/api/utility/') && c.method !== 'GET').length;
  const listWritesBefore = listWrites(), originalList = state.seasons;
  const longSeasonName = 'Holiday essentials and everyday groceries promotion for families across all neighbourhood stores';
  state.seasons = [
    { ...season, seasonId: 701, name: 'November Promotion 2026', startDate: '2026-11-01', endDate: '2026-11-30', weight: 0.8, productCount: 3, version: 1 },
    { ...season, seasonId: 702, name: longSeasonName, activeToday: false, weight: 0.6, productCount: 1 },
    { ...season, seasonId: 703, name: 'Winter essentials', startDate: '2026-12-01', endDate: '2027-01-31', activeToday: false, productCount: 0 }
  ];
  state.memberships.set(701, Array.from({ length: 3 }, (_, i) => ({ ...product(i + 1), productId: i + 1, assignedBy: 12, assignedAt: '2026-11-05T02:00:00Z' })));
  await click('Refresh Seasons'); await has(longSeasonName); await has('3 products'); await has('1 product'); await has('Not active today');
  assert.equal(await evaluate("document.querySelectorAll('.f03-season-list > li').length"), 3);
  assert.equal(await evaluate("document.querySelectorAll('.f03-season-list > li')[2].querySelector('.f03-season-list-meta > li').innerText"), '01/12/2026 – 31/01/2027');
  for (const width of [1440, 820, 390]) {
    await cdp.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true);
    assert.equal(await evaluate("(()=>{const rows=[...document.querySelectorAll('.f03-season-list-row')],buttons=rows.map(r=>r.querySelector('button').getBoundingClientRect());return buttons.every(r=>Math.abs(r.height-buttons[0].height)<1&&Math.abs(r.right-buttons[0].right)<1&&r.right<=innerWidth)&&rows.every(r=>r.querySelector('.f03-season-list-heading').getBoundingClientRect().right<=r.querySelector('button').getBoundingClientRect().left)})()"), true, 'Long names do not overlap consistently aligned actions');
    if (width === 1440) assert.equal(await evaluate("(()=>{const m=[...document.querySelector('.f03-season-list-meta').children].map(e=>e.getBoundingClientRect());return m.every(r=>Math.abs(r.top-m[0].top)<1)})()"), true, 'Desktop metadata stays on one line');
    await capture('compact-seasons-' + width);
  }
  await openSeason('November Promotion 2026'); await has('Product 003');
  assert.equal(await evaluate("[...document.querySelectorAll('[data-season-summary] dt')].map(e=>e.innerText).join('|')"), 'Date Range|Seasonal Priority|Products');
  assert.equal(await enabled('Delete'), false); await click('Close');
  state.seasons = originalList; await click('Refresh Seasons'); await has('Holiday');
  compactListApiMutations = listWrites() - listWritesBefore;
  assert.equal(compactListApiMutations, 0, 'Compact list browsing and opening/closing details only send GET requests');
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  checks.push('Compact list: one/many/long names, active/inactive, compact and cross-year dates, labelled unboxed metadata, aligned single action, 1440/820/390 screenshots, unchanged modal and zero feature API mutations');
  await click('Add Season'); await until("document.activeElement?.getAttribute('aria-label')==='Season Name'", 'Editor starts at name'); await click('Save Season'); await has('dd/mm/yyyy'); await input('Start Date', '2026-12-01'); await input('End Date', '2026-12-31'); await click('Save Season'); await has('Enter a season name');
  await input('Season Name', 'New Season'); await input('Start Date', '2026-12-01'); await input('End Date', '2026-12-31'); await input('Seasonal Priority', '0.7');
  await nativeSpin('Seasonal Priority',1);assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'0.8');
  await nativeSpin('Seasonal Priority',-1);assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'0.7');
  await input('Seasonal Priority','0.333333');await nativeSpin('Seasonal Priority',1);assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'0.433333');
  assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').validity.stepMismatch"),false);
  await input('Seasonal Priority','0.95');await nativeSpin('Seasonal Priority',1);assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'1.0');
  await input('Seasonal Priority','0.333333');await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').focus()");
  await key('ArrowUp');assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'0.433333');
  await key('ArrowDown');assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'0.333333');
  await input('Seasonal Priority','0.05');await nativeSpin('Seasonal Priority',-1);assert.equal(await evaluate("document.querySelector('dialog[open] input[aria-label=\"Seasonal Priority\"]').value"),'0.0');
  await input('Seasonal Priority','0.7');
  const seasonWritesBeforeInvalid=count('/api/utility/seasons','POST');
  await input('Seasonal Priority','1.000001');await click('Save Season');await has('between 0 and 1');
  assert.equal(count('/api/utility/seasons','POST'),seasonWritesBeforeInvalid,'Out-of-range seasonal priority never posts');
  await input('Seasonal Priority','0.7');
  state.duplicate = true; await click('Save Season'); await has('already exists'); assert.equal(await evaluate("document.querySelector('input[aria-label=\"Season Name\"]').value"), 'New Season');
  state.duplicate = false; state.seasonDelay = 500; const beforeCreateSeason = count('/api/utility/seasons', 'POST'); await click('Save Season'); await key('Escape'); assert.equal(await evaluate("Boolean(document.querySelector('dialog[open][aria-label=\"Add Season\"]'))"), true); assert.equal(await enabled('Cancel'), false); await has('Season created successfully'); assert.equal(count('/api/utility/seasons', 'POST'), beforeCreateSeason + 1); state.seasonDelay = 0;
  assert.equal('expectedVersion' in JSON.parse(calls.findLast(c => c.path === '/api/utility/seasons' && c.method === 'POST').body), false);
  await openSeason('New Season'); await has('No products are assigned');
  await evaluate("void(window.seasonDialogIdentity=document.querySelector('dialog[open]'))");
  assert.equal(await evaluate("[...document.querySelectorAll('[data-season-summary] dt')].map(e=>e.innerText).join('|')"), 'Date Range|Seasonal Priority|Products');
  assert.equal(await evaluate("(()=>{const d=document.querySelector('dialog[open]'),id=d.querySelector('[data-season-identity]'),sum=d.querySelector('[data-season-summary]');return id.getBoundingClientRect().bottom<=sum.getBoundingClientRect().top&&[...d.querySelectorAll('footer button')].map(b=>b.innerText).join('|')==='Close'&&id.querySelectorAll('button').length===2&&!id.querySelector('button svg')})()"), true, 'Identity actions precede three summary cards; footer only closes');
  assert.equal(await evaluate("document.querySelector('dialog[open] details').open"), false, 'Weight explanation starts collapsed');
  await click('Edit Season'); await has('Save Changes'); assert.equal(await evaluate("document.querySelector('dialog[open]')===window.seasonDialogIdentity"), true, 'Edit uses the existing dialog DOM node');
  await input('Season Name', 'Updated Season'); state.seasonConflict = true; await click('Save Changes'); await has('updated elsewhere');
  const conflicts = count('/api/utility/seasons/2', 'PUT'); await sleep(100); assert.equal(count('/api/utility/seasons/2', 'PUT'), conflicts); assert.equal(await enabled('Save Changes'), false);
  state.seasonConflict = false; await click('Reload Latest Version'); await has('Your draft is preserved'); assert.equal(await evaluate("document.querySelector('input[aria-label=\"Season Name\"]').value"), 'Updated Season');
  await click('Save Changes'); await has('Season updated successfully'); await has('No products are assigned');
  assert.equal(await evaluate("document.querySelector('dialog[open]')===window.seasonDialogIdentity"), true);
  await input('Select product', 'SKU-'); await until("document.querySelectorAll('[role=option]').length===20", 'First product page'); await click('Load more products'); await until("document.querySelectorAll('[role=option]').length===40", 'Second product page');
  await choose(121); state.assignError = true; await click('Assign Product'); await has('Product is unavailable'); state.assignError = false;
  await click('Assign Product'); await has('Product assigned'); await has('Product 121'); assert.equal(await enabled('Delete'), false);
  await click('Close'); await openSeason('Holiday'); await has('No products are assigned'); await choose(121); await click('Assign Product'); await has('Product assigned'); await has('Product 121');
  assert.equal(state.memberships.get(1)[0].productId, 121); assert.equal(state.memberships.get(2)[0].productId, 121);
  await click('Close'); await openSeason('Updated Season'); await has('Product 121');
  await aria('Unassign Product 121'); await has('Product unassigned'); await has('No products are assigned');
  state.assignExisting = true; await choose(121); await click('Assign Product'); await has('Product assigned'); await has('Product 121'); state.assignExisting = false;
  await aria('Unassign Product 121'); await has('No products are assigned');
  const deleteBeforeCancel = count('/api/utility/seasons/2', 'DELETE'); await click('Delete'); await has('Delete Season'); await click('Cancel'); await has('Assigned Products'); assert.equal(count('/api/utility/seasons/2', 'DELETE'), deleteBeforeCancel);
  await click('Delete'); state.deleteConflict = true; await click('Delete Season'); await has('Unassign every product'); state.deleteConflict = false; await click('Delete Season'); await has('Season deleted');
  await openSeason('Holiday'); await has('Product 121'); await aria('Unassign Product 121'); await has('No products are assigned'); await click('Close');
  checks.push('Header alignment, compact labelled list and single role action; in-place edit/save and 409 draft recovery; unchanged CRUD/membership, empty 201/200/204, delete confirmation/Cancel/409, server Product search beyond 100');

  const november = { ...season, seasonId: 901, name: 'November Promotion 2026', startDate: '2026-11-01', endDate: '2026-11-30', productCount: 3, version: 1 };
  state.seasons.unshift(november); state.memberships.set(901, Array.from({ length: 3 }, (_, i) => ({ ...product(i + 1), productId: i + 1, assignedBy: 12, assignedAt: '2026-11-05T02:00:00Z' })));
  state.seasons.push({ ...season, seasonId: 902, name: 'Future Season', startDate: '2099-01-01', endDate: '2099-12-31', activeToday: false }, { ...season, seasonId: 903, name: 'Past Season', startDate: '2000-01-01', endDate: '2000-12-31', activeToday: false });
  await click('Refresh Seasons'); await has('Not active today'); assert.equal(await evaluate(visible + ".includes('Upcoming')||" + visible + ".includes('Ended')"), false, 'No client-clock season status');
  assert.equal(await evaluate("[...document.querySelectorAll('.f03-season-list-row')].every(r=>r.querySelector('.f03-season-list-heading h2')&&r.querySelector('.f03-season-badge')&&r.querySelector('.f03-season-list-meta').children.length===3&&!r.querySelector('.f03-season-list-meta').innerText.includes('Version')&&r.querySelectorAll('button').length===1)"), true, 'Each compact row keeps its information together');
  await capture('seasons-list-desktop'); await openSeason('November Promotion 2026'); await has('Product 003');
  assert.equal(await enabled('Delete'), false); await has('Unassign all products before deleting this season.');
  assert.equal(await evaluate("[...document.querySelectorAll('[data-season-summary] dd')].at(-1).innerText"), '3');
  await capture('season-details-desktop'); await evaluate("void(window.seasonDialogIdentity=document.querySelector('dialog[open]'))");
  await click('Edit Season'); await has('Save Changes'); await capture('season-edit-mode');
  assert.equal(await evaluate("document.querySelector('dialog[open]')===window.seasonDialogIdentity"), true);
  assert.equal(await enabled('Delete'), false); const writesBeforeDraft = calls.filter(c => c.path.startsWith('/api/utility/seasons') && c.method !== 'GET').length;
  await input('Start Date', '18/11'); await key('Escape'); await has('Discard unsaved changes?'); await click('Keep Editing'); assert.equal(await evaluate("document.querySelector('input[aria-label=\"Start Date\"]').value"), '18/11'); await input('Start Date', '2026-11-01');
  await input('Season Name', 'Unsaved Season Draft'); await key('Escape'); await has('Discard unsaved changes?'); await click('Keep Editing');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Season Name\"]').value"), 'Unsaved Season Draft');
  await aria('Close dialog'); await has('Discard unsaved changes?'); await key('Escape'); await has('Save Changes');
  await click('Cancel'); await has('Product 003'); assert.equal(state.seasons.find(s => s.seasonId === 901).name, november.name);
  await click('Edit Season'); await input('Season Name', 'Discard this draft'); await aria('Close dialog'); await click('Discard Changes'); await until("!document.querySelector('dialog[open]')", 'Explicit discard closes modal');
  assert.equal(calls.filter(c => c.path.startsWith('/api/utility/seasons') && c.method !== 'GET').length, writesBeforeDraft);
  await openSeason('November Promotion 2026'); await has('Product 003');
  for (const width of [820, 390]) {
    await cdp.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });
    assert.equal(await evaluate("(()=>{const d=document.querySelector('dialog[open]'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1})()"), true);
    await capture('season-details-' + width);
  }
  await evaluate("document.querySelector('dialog[open] footer button').focus()"); await key('Tab'); assert.equal(await evaluate("document.querySelector('dialog[open]').contains(document.activeElement)"), true); await key('Tab', 8); assert.equal(await evaluate("document.querySelector('dialog[open]').contains(document.activeElement)"), true);
  await key('Escape'); await until("!document.querySelector('dialog[open]')", 'Escape closes overview'); assert.equal(await evaluate("document.activeElement?.getAttribute('aria-label')"), 'Edit November Promotion 2026');
  const originalMembers = state.memberships.get(1); state.memberships.set(1, Array.from({ length: 45 }, (_, i) => ({ ...product(i + 1), productId: i + 1, assignedBy: 12, assignedAt: '2026-11-05T02:00:00Z' }))); state.seasons.find(s => s.seasonId === 1).productCount = 45;
  await openSeason('Holiday'); await has('Product 020'); assert.equal(await evaluate("(()=>{const e=document.querySelector('.f03-season-products');return e.scrollHeight>e.clientHeight})()"), true);
  await pageNext('assigned products'); await has('Product 021'); await has('Page 2 of 3'); await click('Close');
  state.memberships.set(1, originalMembers); state.seasons = state.seasons.filter(s => s.seasonId < 900); state.seasons[0].productCount = originalMembers.length;
  await click('Refresh Seasons'); await openSeason('Holiday'); await has('No products are assigned');
  await evaluate("history.pushState({},'', '/f03/preview');window.dispatchEvent(new PopStateEvent('popstate'))"); await has('Utility Snapshots'); await until("!document.querySelector('dialog[open]')", 'No orphaned modal on navigation'); await tab('Seasons');
  const savedSeasons = state.seasons; state.seasons = []; await click('Refresh Seasons'); await has('No seasons yet'); state.seasons = savedSeasons; await click('Refresh Seasons'); await has('Holiday');
  state.seasons = Array.from({ length: 21 }, (_, i) => ({ ...season, seasonId: i + 1000, name: `Paged Season ${i + 1}` })); await click('Refresh Seasons'); await has('Paged Season 1'); await pageNext('seasons'); await has('Paged Season 21'); await has('Page 2 of 2'); state.seasons = savedSeasons; await click('Refresh Seasons'); await has('Holiday');
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  checks.push('One dialog DOM node across overview/edit/confirmation; three summary cards and top actions; safe Save/Escape, unsaved Keep/Discard/Cancel, native focus trap/restore, read-only access, server-only status, real pagination, 45 assigned products and 390/820/1440 modal bounds');
  await merchantProductChecks();

  await tab('Snapshots');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('nav[aria-label=\"Utility Planner tabs\"] button')].map(b=>b.innerText)"), ['Weight Settings','Seasons','Product Weights','Snapshots']);
  const beforeDirectPreview = count('/api/utility/preview', 'POST');
  await input('Start Date', '2026-10-01'); await input('End Date', '2026-10-31');
  assert.equal(await evaluate("document.querySelector('input[aria-label=\"Start Date\"]').value"), '01/10/2026');
  await input('End Date', '2026-09-30'); assert.equal(await enabled('Create Snapshot'), false);
  await input('End Date', '31/02/2026');
  let before = count('/api/utility/snapshots', 'POST');
  await evaluate("document.querySelector('[data-create-snapshot] form').requestSubmit()"); await sleep(80);
  assert.equal(count('/api/utility/snapshots', 'POST'), before, 'An invalid displayed date cannot submit an older valid ISO value');
  await input('End Date', '2026-10-31'); await click('Create Snapshot'); await confirmationOpen();await confirmationLayoutChecks();
  await key('Escape'); await until("!document.querySelector('dialog[open]')", 'Create confirmation Escape');
  assert.equal(count('/api/utility/snapshots', 'POST'), before);
  state.createDelay = 500; state.createId = 936; state.snapshotTotal = 432.123456;state.createWarnings=['MISSING_PUSH_DAY'];
  await click('Create Snapshot'); await confirmationOpen();
  await evaluate("(()=>{const b=[...document.querySelectorAll('dialog button')].find(b=>b.innerText==='Create Snapshot');b.click();b.click();})()");
  await until("document.querySelector('[data-create-snapshot]').dataset.state==='creating'", 'Single pending creation');
  assert.equal(await evaluate("[...document.querySelectorAll('[data-create-snapshot] fieldset button')].every(b=>b.matches(':disabled'))"),true,'Date shortcuts are disabled while creating');
  await key('Escape'); assert.equal(await evaluate("!!document.querySelector('dialog[open]')"), true, 'Pending confirmation cannot be dismissed');
  await snapshotCreated(936);
  await until("document.querySelector('table[aria-label=\"Saved snapshots\"]')?.tBodies[0]?.rows[0]?.innerText.includes('Snapshot #936')",'Saved history refreshes automatically with the actual new Snapshot');
  assert.equal(count('/api/utility/snapshots', 'POST'), before + 1);
  assert.equal(count('/api/utility/preview', 'POST'), beforeDirectPreview, 'Direct creation never requires a Preview POST');
  assert.equal(await evaluate("document.querySelector('[data-create-snapshot]').querySelectorAll('dl,form').length"),1,'Success shows only the saved dates summary and no creation form');await has('1 warning saved');
  assert.deepEqual(Object.keys(JSON.parse(calls.findLast(c=>c.path==='/api/utility/snapshots'&&c.method==='POST').body)).sort(), ['asOfDate','rangeEnd','rangeStart']);
  state.createDelay = 0;
  for(const width of [1440,390]) { await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,'Snapshot result fits '+width); }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await click('View Details'); await has('Saved Weight Settings');await has('432.123456');await expandSnapshotWarnings();await has('no Push Day'); await click('Close'); await snapshotCreated(936);
  await click('Create Another Snapshot'); state.snapshotTotal = null;state.createWarnings=[];
  state.snapshotNoData = true; before = count('/api/utility/snapshots','POST');
  await click('Create Snapshot'); await confirmSnapshot(); await has('This store has no transaction data yet');
  assert.equal(count('/api/utility/snapshots','POST'),before+1);state.snapshotNoData=false;
  await input('End Date','2026-10-30');
  await until("![...document.querySelectorAll('[data-create-snapshot] [data-guidance=no-transaction-data]')].some(e=>e.getClientRects().length)", 'Changing dates clears an old creation error');
  await tab('Weight Settings');await input('Sales Window','32');await tab('Snapshots');
  assert.equal(await enabled('Create Snapshot'),false,'Unsaved settings block direct creation');
  await tab('Weight Settings');await click('Save Settings');await has('Weight Settings saved');await tab('Snapshots');
  before=count('/api/utility/snapshots','POST');state.snapshotNetworkError=true;state.createId=935;
  await click('Create Snapshot');await confirmSnapshot();await has('Snapshot creation could not be confirmed');
  assert.equal(count('/api/utility/snapshots','POST'),before+1);assert.equal(await enabled('Create Snapshot'),false);
  await click('Check Saved Snapshots');await has('Snapshot #935');await has('I checked Saved Snapshots');
  assert.equal(count('/api/utility/snapshots','POST'),before+1,'Checking history never replays a mutation');
  state.snapshotNetworkError=false;await click('I checked Saved Snapshots');await until(buttons+".some(b=>b.innerText.trim()==='Create Snapshot'&&!b.disabled)",'Explicit recovery allows a new confirmation');
  state.snapshotError=true;await click('Create Snapshot');await confirmSnapshot();await has('No automatic retry');
  assert.equal(count('/api/utility/snapshots','POST'),before+2);state.snapshotError=false;
  await click('Check Saved Snapshots');await has('I checked Saved Snapshots');await click('I checked Saved Snapshots');
  state.historyError=true;await click('Refresh Snapshots');await has('The service is temporarily unavailable');state.historyError=false;state.historyEmpty=true;await click('Refresh Snapshots');await has('No saved snapshots yet');state.historyEmpty=false;await click('Refresh Snapshots');await has('READY');
  await evaluate("history.pushState({},'', '/f03/preview');window.dispatchEvent(new PopStateEvent('popstate'))");await has('Utility Snapshots');
  assert.equal(await evaluate('location.pathname'),'/f03/snapshots','Legacy Preview URL safely redirects');
  checks.push('Direct creation only, no Preview requests, exact dates, confirmation/Escape, invalid dates, saved settings, empty transactions, duplicate clicks, compact success with saved warnings, lost response/503 recovery, responsive result and legacy URL');

  for (const version of ['W2', 'F03_LINEAR_V1', 'EXPIRY_PRODUCT_EARLIEST_BATCH_BINARY_V1']) {
    state.matrixMode=version;state.matrixMany=version==='W2';state.matrixDelay=500;state.matrixWarnings=version==='W2'?Array.from({length:35},(_,i)=>'Product 1: MISSING_PUSH_DAY (batch '+(i+1)+')'):[];state.historyWarnings[21]=[...state.matrixWarnings];
    const matrixReads=()=>calls.filter(c=>/^\/api\/utility\/snapshots\/\d+\/matrix$/.test(c.path)).length;
    const beforeMatrix=matrixReads();
    await session('Merchandiser','/f03/snapshot/detail?id=21');await has('Saved Weight Settings');await has('Snapshot Matrix');await has('Loading matrix...');
    await until("Boolean(document.querySelector('ul[aria-label=\"Utility matrix rows\"]'))",'Automatic Matrix response rendered');
    assert.equal(matrixReads(),beforeMatrix+1,'Opening Details automatically requests Matrix exactly once for '+version);
    const first=calls.findLast(c=>c.path==='/api/utility/snapshots/21/matrix');
    assert.equal(new URLSearchParams(first.query).get('page'),'0');assert.equal(new URLSearchParams(first.query).get('pageSize'),'20');
    assert.equal(await evaluate("document.querySelector('dialog[open]').innerText.includes('View Snapshot Matrix')"),false);
    assert.equal(await evaluate("/Created By|User #|sourceHash|matrixHash|scoringVersion|Technical Details/.test(document.querySelector('dialog[open]').innerText)"),false);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('dialog[open] header')).backgroundColor"),'rgb(30, 58, 47)');
    assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-snapshot-details] dl dd')).fontSize"),'30px');
    for(const width of [1440,820,390,320]) {
      await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:width<768});
      assert.equal(await evaluate("(()=>{const d=document.querySelector('dialog[open]'),r=d.getBoundingClientRect(),body=d.querySelector('.f03-season-dialog-body'),h=d.querySelector('header'),f=d.querySelector('footer');return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1&&getComputedStyle(body).overflowY==='auto'&&getComputedStyle(h).flexShrink==='0'&&getComputedStyle(f).flexShrink==='0'&&(innerWidth<1280||r.width>1100)})()"),true,'Wide Snapshot dialog stays inside viewport with internal scrolling and fixed header/footer at '+width);
      await savedSettingsLayout();
    }
    if(version==='W2') {
      assert.equal(await evaluate("document.querySelectorAll('dialog[open] [data-snapshot-warnings]').length===1&&!document.querySelector('dialog[open] [data-matrix-warning-summary]')"),true,'Saved warnings are not duplicated above Matrix');
      assert.equal(await evaluate("document.querySelector('dialog[open] [data-snapshot-warnings] > summary').innerText.includes('35 warnings')"),true,'The actual saved warning count is retained');
      assert.equal(await evaluate("document.querySelector('dialog[open] [aria-labelledby=\"f03-snapshot-matrix-title\"]').innerText.includes('Product weights and utility values saved for this snapshot.')"),true);
      assert.equal(await evaluate("[...document.querySelectorAll('dialog[open] table summary')].some(e=>e.innerText.includes('View Issue'))"),true,'Row warnings remain available');
      assert.equal(await evaluate("document.querySelector('ul[aria-label=\"Utility matrix rows\"]').children.length"),20);
      assert.equal(await evaluate("(()=>{const d=document.querySelector('dialog[open]'),body=d.querySelector('.f03-season-dialog-body'),h=d.querySelector('header'),f=d.querySelector('footer'),ht=h.getBoundingClientRect().top,ft=f.getBoundingClientRect().bottom;body.scrollTop=body.scrollHeight;return body.scrollHeight>body.clientHeight&&ht===h.getBoundingClientRect().top&&ft===f.getBoundingClientRect().bottom})()"),true,'Matrix scrolls without moving header/footer');
      await pageNext('matrix rows');await has('Page 2 of 2');
      assert.equal(matrixReads(),beforeMatrix+2,'Matrix pagination requests only the next server page');
      assert.equal(await evaluate("document.querySelector('ul[aria-label=\"Utility matrix rows\"]').children.length"),1);
    }
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await key('Escape');await has('Utility Snapshots');assert.equal(await evaluate('location.pathname'),'/f03/snapshots');
  }
  state.matrixDelay=0;state.matrixMany=false;state.matrixWarnings=[];delete state.historyWarnings[21];state.emptyMatrix=true;
  await session('Merchandiser','/f03/snapshot/matrix?id=21');await has('No utility rows were returned for this page.');
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"),true,'Legacy Matrix URL opens the integrated Details dialog');
  assert.equal(await evaluate("document.querySelector('main').innerText.includes('Preview')"),false);state.emptyMatrix=false;
  await click('Close');await has('Utility Snapshots');
  state.matrixMode = 'W2';state.matrixMany=false; state.unsupported = true; const beforeUnsupported = count('/api/utility/snapshots/21'); await session('Merchandiser', '/f03/snapshot/detail?id=21'); await has('Contact your administrator'); assert.equal(await enabled('Retry Snapshot'), false); await sleep(150); assert.equal(count('/api/utility/snapshots/21'), beforeUnsupported + 1); state.unsupported = false;
  state.forbiddenMatrix = true; await session('Merchandiser', '/f03/snapshot/matrix?id=21'); await has('Access denied'); await has('Saved Weight Settings'); state.forbiddenMatrix = false;await click('Retry Matrix');await until("Boolean(document.querySelector('ul[aria-label=\"Utility matrix rows\"]'))",'Matrix retry restores rows');
  await click('Close');await has('Utility Snapshots');
  state.matrixLateTest=true;state.matrixDelay=700;
  await evaluate("history.pushState({},'', '/f03/snapshot/detail?id=31');window.dispatchEvent(new PopStateEvent('popstate'))");await has('Loading matrix...');
  await click('Close');state.matrixDelay=0;
  await evaluate("history.pushState({},'', '/f03/snapshot/detail?id=32');window.dispatchEvent(new PopStateEvent('popstate'))");await has('Snapshot #32');
  await until("Boolean(document.querySelector('ul[aria-label=\"Utility matrix rows\"]'))",'New Snapshot Matrix loaded');await sleep(750);
  assert.equal(await evaluate("document.querySelector('dialog[open]').innerText.includes('999,999.123456')"),false,'Late Matrix data from a closed Snapshot never enters another Snapshot');
  state.matrixLateTest=false;await click('Close');
  checks.push('Integrated 20-row Matrix for W2 and legacy snapshots; server pagination/loading/retry/empty; wide scrolling dialog; distinct warnings; local Created At; legacy URL and late-response isolation; unsupported versions and read-only permissions preserved');

  await savedSnapshotUiChecks();
  await calendarWorkflowChecks();
  for (const role of ['Merchandiser', 'Store Admin']) {
    await session(role);
    await until("!!document.querySelector('.f03-planner nav')", 'F03 navigation loaded for '+role);
    for (const width of [390, 1440]) {
      await cdp.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });
      for (const label of ['Seasons', 'Product Weights', 'Snapshots', 'Weight Settings']) await tab(label);
    }
  }
  checks.push('One navigation above all four F03 page headings for both roles on desktop and mobile');
  await snapshotAnalysisHandoffChecks();
  await storeAdminChecks();
  const featureCalls = () => calls.filter(c => !c.path.startsWith('/api/auth/')).length, beforeDenied = featureCalls();
  for (const [role, path] of [['Store Admin', '/f03/snapshot/detail?id=21'], ['Store Admin', '/f03/snapshot/matrix?id=21'], ['System Admin', '/f03/seasons'], ['End-Customer', '/f03/seasons']]) { await session(role, path); await has('Access Restricted'); }
  assert.equal(featureCalls(), beforeDenied);
  await session('Store Admin', '/f03/product-weights'); await has('Product Weights');
  assert.equal(await evaluate('location.pathname'), '/f03/product-weights');
  await session('Merchandiser', '/f03/snapshot'); await has('Utility Snapshots'); await until(buttons + ".some(b=>b.innerText.trim()==='Create Snapshot'&&!b.disabled)", 'Legacy Snapshot bookmark supports direct creation');
  await session('Merchandiser'); await has('Save Settings');
  for (const width of [390, 820]) {
    await cdp.call('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: width < 768 });
    await tab('Weight Settings'); assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true); await capture('configuration-' + width);
    await tab('Seasons'); await has('Holiday'); assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true); await capture('seasons-' + width);
    await click('Add Season'); await capture('season-form-' + width); await aria('Open calendar for Start Date'); await until("Boolean(document.querySelector('.app-calendar:popover-open'))", 'Calendar in Season dialog'); assert.equal(await evaluate("document.querySelector('dialog[open]').contains(document.querySelector('.app-calendar'))"), true); await capture('season-calendar-' + width); await key('Escape'); assert.equal(await evaluate("Boolean(document.querySelector('dialog[open]'))"), true); await click('Cancel');
    await tab('Snapshots');await has('Create Snapshot');assert.equal(await evaluate("document.querySelector('[data-create-snapshot]').innerText.includes('Preview')"),false);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);
    await tab('Snapshots'); await has('READY'); assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'), true); await capture('snapshots-' + width);
  }
  await cdp.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await session('System Admin', '/admin/lambda-policy'); await has('Priority Strength Policy'); assert.equal(await evaluate("!!document.querySelector('input[aria-label=\"Minimum Lambda\"]')"), false);
  await has('No changes to save.');
  await has('About Priority Strength');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('aside[aria-label="About Priority Strength"] h3')].map(el=>el.textContent)`),['System Admin','Stores']);
  assert.equal(await evaluate(`!!(document.querySelector('aside[aria-label="About Priority Strength"]').compareDocumentPosition(document.querySelector("#global-priority-strength")) & Node.DOCUMENT_POSITION_FOLLOWING)`),true);
  const savedMaximum = await evaluate('document.getElementById("lambda-policy-maximum").value');
  const policyLabel = 'Maximum Priority Strength (λ)';
  assert.equal(await evaluate('document.querySelector("#global-priority-strength").closest("section").querySelectorAll("dd")[1].innerText.startsWith("0 – ")'),true);
  assert.equal(await enabled('Save Policy'),false);
  const equivalent = savedMaximum.includes('.') ? savedMaximum.padEnd(savedMaximum.indexOf('.')+5,'0') : savedMaximum+'.000';
  await input(policyLabel,equivalent);await has('No changes to save.');
  assert.equal(await enabled('Save Policy'),false);
  for(const width of [320,390,768,1440,1920]){
    await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true,'Policy fits '+width);
    const panel = await evaluate(`(() => {
      const [left,right] = [...document.querySelectorAll('aside[aria-label="About Priority Strength"] h3')].map(h => h.parentElement.parentElement.getBoundingClientRect());
      return { sameRow: Math.abs(left.top-right.top)<1, equalWidths: Math.abs(left.width-right.width)<1 };
    })()`);
    assert.deepEqual(panel,{sameRow:width>=640,equalWidths:true},'Priority information layout at '+width);
    assert.equal(await evaluate('document.querySelector("#lambda-policy-maximum").getBoundingClientRect().left>document.querySelector("form h3").getBoundingClientRect().left+8'),width>=1024,'Policy form columns at '+width);
    if(artifacts&&(width===390||width>=1440)){
      await evaluate('window.scrollTo(0,0)');
      const {cssContentSize}=await cdp.call('Page.getLayoutMetrics');
      const {data}=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:Math.ceil(cssContentSize.width),height:Math.ceil(cssContentSize.height),scale:1}});
      writeFileSync(join(artifacts,'priority-policy-'+width+'.png'),Buffer.from(data,'base64'));
    }
  }
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await input(policyLabel,'0');await has('Unsaved changes');
  assert.equal(await enabled('Save Policy'),true);
  assert.equal(await evaluate('document.querySelector("[data-priority-warning]").dataset.priorityWarning'),'lowering');
  await capture('priority-policy-lowering');
  const policyReads=count('/api/system/utility/lambda-policy','GET');
  const refreshDialog=new Promise(resolve=>cdp.on('Page.javascriptDialogOpening',resolve));
  const cancelRefresh=aria('Refresh Priority Strength Policy');
  await refreshDialog;await cdp.call('Page.handleJavaScriptDialog',{accept:false});await cancelRefresh;
  assert.equal(count('/api/system/utility/lambda-policy','GET'),policyReads);
  await click('Discard Changes');await has('No changes to save.');
  assert.equal(await evaluate('document.getElementById("lambda-policy-maximum").value'),savedMaximum);
  state.policyReadError=true;await aria('Refresh Priority Strength Policy');await has('The service is temporarily unavailable');
  state.policyReadError=false;await aria('Refresh Priority Strength Policy');await has('No changes to save.');
  for(const bad of ['', '1000000000000000000000000']){
    await input(policyLabel,bad);assert.equal(await enabled('Save Policy'),false);
  }
  await click('Discard Changes');
  await input('Maximum Priority Strength (λ)','0.2');await nativeSpin('Maximum Priority Strength (λ)',1);assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'0.3');
  await input('Maximum Priority Strength (λ)','0.333333');await nativeSpin('Maximum Priority Strength (λ)',1);assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'0.433333');
  assert.equal(await evaluate("document.querySelector('input[type=number]').validity.stepMismatch"),false);
  await key('ArrowDown');assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'0.333333');
  await nativeSpin('Maximum Priority Strength (λ)',1);await nativeSpin('Maximum Priority Strength (λ)',-1);assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'0.333333');
  await key('ArrowUp');assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'0.433333');await key('ArrowDown');
  await input('Maximum Priority Strength (λ)','0.05');await nativeSpin('Maximum Priority Strength (λ)',-1);assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'0.0');
  await input('Maximum Priority Strength (λ)','9007199254740992.123456');await nativeSpin('Maximum Priority Strength (λ)',1);assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'9007199254740992.223456');
  await nativeSpin('Maximum Priority Strength (λ)',-1);assert.equal(await evaluate("document.querySelector('input[type=number]').value"),'9007199254740992.123456');
  const policyWrites=count('/api/system/utility/lambda-policy','PUT');
  await input('Maximum Priority Strength (λ)','-0.1');await evaluate("document.querySelector('form').requestSubmit()");assert.equal(count('/api/system/utility/lambda-policy','PUT'),policyWrites);
  await input('Maximum Priority Strength (λ)','0.1234567');await evaluate("document.querySelector('form').requestSubmit()");assert.equal(count('/api/system/utility/lambda-policy','PUT'),policyWrites);
  await input('Maximum Priority Strength (λ)','0.234567');await click('Save Policy');await has('Priority Strength Policy updated');assert.equal(JSON.parse(calls.findLast(c=>c.path==='/api/system/utility/lambda-policy'&&c.method==='PUT').body).lambdaMax,0.234567);
  checks.push('PASS all three native fields: pointer up/down and keyboard use exact tenths, large decimals retain every digit, manual precision and Backend ranges/validation preserved; Importance steps 0.1 and Sales Window 1');
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:true});
  await input('Maximum Priority Strength (λ)', '0.4'); await click('Save Policy'); await has('Priority Strength Policy updated'); assert.deepEqual(JSON.parse(calls.findLast(c => c.path === '/api/system/utility/lambda-policy' && c.method === 'PUT').body), { lambdaMax: 0.4 }); await capture('lambda-policy-390');
  checks.push('Store Admin read-only across four tabs; role denial without feature requests; legacy links; System Admin lambdaMax-only policy; responsive 1440/820/390 without page overflow');
  precisionFixture = true; state.matrixMode = 'W2'; state.forbiddenMatrix = false; state.unsupported = false;
  const beforePrecisionWrites = calls.filter(c=>c.method !== 'GET' && !c.path.startsWith('/api/auth/')).length;
  await session('Merchandiser', '/f03/snapshot/detail?id=21'); await has('12,345,678,901.123456'); await has('0.333333333333333333');
  await session('Store Admin', '/f03/snapshots'); await has('12,345,678,901.123456');
  assert.equal(calls.filter(c=>c.method !== 'GET' && !c.path.startsWith('/api/auth/')).length,beforePrecisionWrites);
  checks.push('Raw numeric JSON: scale-6 utility and scale-18 risk retain exact digits in frozen Snapshot/Matrix and read-only history; no feature mutations');
  assert.equal(count('/api/utility/preview','POST'),0,'No user-facing F03 flow sends Preview');assert.deepEqual(unexpected, []); assert.deepEqual(errors, []); assert.equal(calls.some(c => c.method === 'PATCH' && c.path.includes('/scores')), false);
  console.log(JSON.stringify({ result: 'PASS (HTTP fixtures only; real E2E not run)', checks, interceptedApiCalls: calls.length, compactListApiMutations, realBackendWrites: 0, artifacts }, null, 2));
} catch (error) { try { await capture('failure'); } catch {} console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, errors, unexpected, pageDiagnostics: await evaluate("({location:location.href,active:document.activeElement?.tagName,text:document.querySelector('main')?.innerText.slice(0,2200),save:[...document.querySelectorAll('form button[type=submit]')].map(b=>({parent:b.parentElement.outerHTML.slice(0,500),justify:getComputedStyle(b.parentElement).justifyContent,right:b.getBoundingClientRect().right,formRight:b.closest('form').getBoundingClientRect().right,last:b.closest('form').lastElementChild.contains(b),scroll:document.documentElement.scrollWidth,width:innerWidth}))})").catch(()=>null), modalDiagnostics: await evaluate("[...document.querySelectorAll('dialog')].map(e=>({label:e.getAttribute('aria-label'),open:e.open,text:e.innerText.slice(-500)}))").catch(()=>null), artifacts }, null, 2)); process.exitCode = 1; }
finally {
  if (cdp) { try { await cdp.call('Browser.close'); } catch {} cdp.ws.close(); }
  if (chrome.exitCode === null) await Promise.race([new Promise(r => chrome.once('exit', r)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile); if (dirname(target) === root && basename(target).startsWith('paspm-f03-browser-')) { try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {} }
}
