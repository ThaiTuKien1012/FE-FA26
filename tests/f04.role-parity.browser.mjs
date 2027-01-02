// node --import tsx tests/f04.browser.mjs (Vite must be running).
// All /api requests are intercepted before navigation. No real backend writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { progress, summary } from './f04.fixtures.ts';
import { storefrontFixture } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir()), profile = mkdtempSync(join(base, 'paspm-f04-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-f04-preview-'));
const chrome = spawn(process.env.F04_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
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
const calls = [], errors = [], unexpected = [], checks = [];
const state = { role: 'STORE_ADMIN', storeId: 1, accepted: false, holdPost: false, network: false, postStatus: 202, current: progress(), result: summary(), issueRows: false, excelStatus:201, excelNetwork:false, holdExcel:false, excelName:'sales.xlsx', excelResult:summary({importBatchId:51,filename:'sales.xlsx'}) };
const session = "(await (window.fixtureAuth ??= import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name))).authService";
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)})`, text);
async function click(label) {
  await until(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled)`, 'Enabled '+label);
  assert.equal(await page.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&b.getClientRects().length);if(!b||b.disabled)return false;b.click();return true;})()`), true, 'Clickable: ' + label);
}
async function navigate(path) {
  await page.evaluate(`history.pushState({},'',${JSON.stringify(path)});dispatchEvent(new PopStateEvent('popstate'));`);
}
async function login(role = 'STORE_ADMIN', storeId = 1) {
  state.role = role; state.storeId = storeId;
  await page.evaluate(`(async()=>{const auth=${session};auth.endLocal();await auth.authenticate('/api/auth/login',{email:'fixture@example.invalid',password:'fixture-only'});})()`);
  await navigate('/store/transactions/import');
}
async function choose(name='sales.csv', contents) {
  const extension=/\.xlsx$/i.test(name)?'xlsx':/\.xls$/i.test(name)?'xls':null;
  if(extension)state.excelName=name;
  const bytes=contents===undefined && extension ? readFileSync(new URL('../public/templates/f04/transactions-template.'+extension,import.meta.url)) : Buffer.from(contents??'source_order_id,occurred_at,sku,quantity,unit_price,unit_cost,status\n');
  const mime=extension==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':extension==='xls'?'application/vnd.ms-excel':'text/csv';
  await page.evaluate(`(()=>{const input=document.querySelector('#f04-csv-file'),transfer=new DataTransfer();transfer.items.add(new File([Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}),c=>c.charCodeAt(0))],${JSON.stringify(name)},{type:${JSON.stringify(mime)}}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
}
async function capture(name) { if (!artifacts) return;
  const result = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(result.data, 'base64'));
}
const excelHistory = new Map();
const excelPosts = () => calls.filter(c=>c.path.endsWith('/excel'));
const posts = () => calls.filter(c => c.path.endsWith('/csv/async'));
const progressReads = () => calls.filter(c => c.path.endsWith('/progress'));
async function setProgress(patch, percent) {
  state.current = progress(patch);
  // Scheduled reads continue while active; an explicit refresh is also safe.
  await until(`!document.querySelector('.f04-progress-actions button')?.disabled`, 'status refresh available');
  await click('Refresh status');
  if (percent !== undefined) await until(`document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')===${JSON.stringify(String(percent))}`, 'measured percent ' + percent);
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!path.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  calls.push({ path, query: url.search, method: request.method, headers: request.headers, body: request.postData });
  let body, responseCode = 200, front;
  if(path==='/api/transactions'||path==='/api/transactions/imports')while(state.holdReads&&!closing)await sleep(20);
  if (path === '/api/auth/login' || path === '/api/auth/refresh') body = { accessToken: 'fixture-only-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-only-csrf' };
  else if (path === '/api/auth/me') body = { userId: 12, name: 'F04 Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: state.storeId, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/store/profile' && request.method === 'GET') body = {
    storeId: state.storeId, name: 'Fixture Store', slug: 'fixture-store', status: 'ACTIVE',
    address: null, phone: null, iconUrl: null, bannerUrl: null, version: 1,
  };
  else if (path === '/api/transactions/imports/csv/async') {
    assert.equal(request.method, 'POST');
    assert.ok(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'idempotency-key' && /^[\w.:-]{1,128}$/.test(value)));
    while (state.holdPost && !closing) await sleep(20);
    state.accepted = true;
    if (state.network) return page.call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    responseCode = state.postStatus; body = responseCode === 202 ? state.current : { error: 'Controlled request failure' };
  } else if(path==='/api/transactions/imports/excel') {
    assert.equal(request.method,'POST');assert.equal(url.search,'');
    assert.equal(Object.entries(request.headers).some(([k])=>k.toLowerCase()==='idempotency-key'),false);
    assert.ok(Object.entries(request.headers).some(([k,v])=>k.toLowerCase()==='content-type'&&/multipart\/form-data; boundary=/.test(v)));
    if(request.postData)assert.ok(request.postData.includes('name="file"'));
    while(state.holdExcel&&!closing)await sleep(20);
    if(state.excelNetwork)return page.call('Fetch.failRequest',{requestId,errorReason:'InternetDisconnected'});
    responseCode=state.excelStatus;body=responseCode===201?{...state.excelResult,filename:state.excelName}:{error:'Workbook contains unsupported formulas'};
    if(responseCode===201)excelHistory.set(body.importBatchId,body);
  } else if (/^\/api\/transactions\/imports\/\d+\/progress$/.test(path)) body = path.includes('/43/') ? progress({ importBatchId: 43, status: 'COMPLETED', stage: 'LEGACY', progressPercent: 100 }) : { ...state.current, importBatchId: Number(path.split('/').at(-2)) };
  else if (/^\/api\/transactions\/imports\/\d+\/errors$/.test(path)) {
    const index = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('pageSize') || 20);
    body = { content: Array.from({ length: index === 0 ? size : 1 }, (_, i) => ({ rowNumber: index * size + i + 2, sourceOrderId: 'ORDER-' + i, status: 'REJECTED', errorDetails: '[{"field":"sku","message":"Unknown product"}]' })), page: index, pageSize: size, totalElements: 21 };
    if (path.endsWith('/52/errors')) body = { content: [{ rowNumber: 2, sourceOrderId: 'QA-DELETED', status: 'PROCESSED',
      errorDetails: JSON.stringify([{ rowNumber: 2, field: 'sku', message: 'PRODUCT_DELETED: SKU belongs to a deleted product' }]) }],
      page: index, pageSize: size, totalElements: 1 };
  } else if (/^\/api\/transactions\/imports\/\d+$/.test(path)) body = excelHistory.get(Number(path.split('/').at(-1))) ?? (path.endsWith('/43') ? summary({ importBatchId: 43, filename: 'legacy.csv' }) : { ...state.result, importBatchId: Number(path.split('/').at(-1)) });
  else if (path === '/api/transactions/imports') {
    const index = Number(url.searchParams.get('page') || 0);
    const statuses = ['QUEUED', 'PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED', 'RECEIVING'];
    body = { content: index === 0 ? [...excelHistory.values(),...statuses.map((status, i) => summary({ importBatchId: 41 + i, filename: i === 2 ? 'legacy.csv' : 'sales.csv', status }))] : [summary({ importBatchId: 11 })], page: index, pageSize: 20, totalElements: 21 };
  } else if (path === '/api/transactions') body = { content: [1,2,3,4,5].map(id => ({transactionId:id,sourceSystem:'CSV_UPLOAD',sourceOrderId:'SALE-00'+id,occurredAt:'2026-11-12T02:00:00Z',status:({2:'CANCELLED',3:'REFUNDED',4:'PARTIAL_REFUND'})[id]??'COMPLETED',f03Eligible:id===1,totalAmount:1234.5,items:[]})),page:0,pageSize:20,totalElements:5 };
  else if (/^\/api\/transactions\/\d+$/.test(path)) { const id=Number(path.split('/').at(-1));body={transactionId:id,sourceSystem:'CSV_UPLOAD',sourceOrderId:'SALE-00'+id,occurredAt:'2026-11-12T02:00:00Z',status:({2:'CANCELLED',3:'REFUNDED',4:'PARTIAL_REFUND'})[id]??'COMPLETED',f03Eligible:id===1,totalAmount:1234.5,items:[{transactionItemId:id,productId:31,sku:'FM26-0290',productName:'Fixture milk',quantity:1,unitPrice:id===5?8:12.5,unitCost:10.4}]};
  } else if (path === '/api/products') body = { content: [], page: 0, pageSize: 20, totalElements: 0, totalPages: 0 };
  else if (path === '/api/categories' || path === '/api/system/stores') body = [];
  else if (path === '/api/utility/config') body = { config: { enableStock: true, enableExpiry: true, enableSeason: true, alpha: 1, beta: 1, gamma: 1, lambda: .1, expiryWindowDays: null, version: 1, scoringVersion: 'v1.2' }, lambdaPolicy: { lambdaMin: 0, lambdaMax: .5, version: 1 }, lambdaValid: true };
  else if (front = storefrontFixture(path, request.method)) { responseCode = front.status; body = front.body; } else { unexpected.push(path); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  const responseHeaders = [{ name: 'Content-Type', value: 'application/json' }];
  if (path === '/api/auth/login' || path === '/api/auth/refresh') responseHeaders.push({ name: 'Set-Cookie', value: 'PASPM-CSRF=fixture-only-csrf; Path=/; SameSite=Lax' });
  if(path==='/api/transactions'||path==='/api/transactions/imports'){
    if(path==='/api/transactions'){const p=Number(url.searchParams.get('page')||0);body={...body,page:p,totalElements:25,content:Array.from({length:p?5:20},(_,i)=>({...body.content[i%5],transactionId:p*20+i+1,sourceOrderId:'SALE-00'+(p*20+i+1)}))};}
    if(state.readMode==='empty')body={...body,content:[],page:0,totalElements:0};
    if(state.readMode==='error'){responseCode=500;body={error:'SQLException secret_trace internal'};}
  }
  if(state.debugRows&&/\/errors$/.test(path))body={...body,content:[{rowNumber:2,sourceOrderId:'ORDER-1',status:'REJECTED',errorDetails:'{"trace":"SQLException secret_trace"}'}]};
  await page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders, body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !existsSync(portFile); i++) await sleep(100);
  assert.ok(existsSync(portFile), 'Chrome started');
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data => fixture(data).catch(error => { if (!closing && !/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
  await page.call('Page.navigate', { url: origin + '/login' });
  await until("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')", 'session module');
  state.current=progress({status:'COMPLETED_WITH_ERRORS',stage:'COMPLETED',processedCount:1000,progressPercent:100});
  state.result=summary({status:'COMPLETED_WITH_ERRORS',validCount:998,rejectedCount:2,rejectedOrderCount:1,conflictOrderCount:1,totalOrderCount:502});
  const styles={};
  async function sameStyle(selector,key){
    const value=await page.evaluate(`(()=>{const s=getComputedStyle(document.querySelector(${JSON.stringify(selector)}));return [s.fontSize,s.fontWeight,s.color,s.backgroundColor,s.borderRadius,s.padding,s.height,s.gap]})()`);
    if(styles[key])assert.deepEqual(value,styles[key],'Both roles use the same '+key+' design');else styles[key]=value;
  }
  async function closeImport(){await page.evaluate(`document.querySelector('[aria-label="Close import details"]').click()`);await until('!document.querySelector("dialog")','Details closed');}
  async function closeSale(){await page.evaluate(`document.querySelector('[aria-label="Close transaction details"]').click()`);await until('!document.querySelector("dialog")','Details closed');}
  for(const role of ['STORE_ADMIN','MERCHANDISER']){
    await page.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1080,deviceScaleFactor:1,mobile:false});
    state.readMode='normal';await login(role);await has(role==='STORE_ADMIN'?'Upload CSV':'Permission Required');
    const before=calls.filter(c=>c.method==='POST'&&c.path.includes('/transactions')).length;
    state.holdReads=true;await navigate('/store/transactions/history');await has('Loading import history...');state.holdReads=false;await has('legacy.csv');
    for(const label of ['Imported orders','Existing orders skipped','Conflicting orders'])await has(label);
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.f04h-details-button')].every(b=>b.textContent==='View Details'&&!b.querySelector('svg'))`),true);
    await sameStyle('.f04h-details-button','import button');
    await page.evaluate(`document.querySelector('[aria-label="Next page: Import history"]').click()`);await has('Page 2 of 2');await has('#11');
    await page.evaluate(`document.querySelector('[aria-label="Previous page: Import history"]').click()`);await has('legacy.csv');
    await page.evaluate(`document.querySelector('[aria-label="View details for batch 41"]').click()`);await has('Unknown product');
    for(const label of ['Imported orders','Existing orders skipped','Rejected orders','Conflicting orders','Total rows','Valid rows','Rejected rows','Imported sales may be excluded from analysis'])await has(label);
    assert.equal(await page.evaluate(`document.querySelector('dialog').innerText.includes('New orders saved')||document.querySelector('dialog').innerText.includes('Duplicate orders')||document.querySelector('dialog').innerText.includes('Conflict orders')`),false);
    await sameStyle('dialog','import modal');
    await page.evaluate(`document.querySelector('[aria-label="Next page: Error details"]').click()`);await has('Page 2 of 2');
    await closeImport();
    state.debugRows=true;await page.evaluate(`document.querySelector('[aria-label="View details for batch 41"]').click()`);await has('These details could not be read.');
    assert.equal(await page.evaluate(`/SQLException|secret_trace|\{"/.test(document.querySelector('dialog').innerText)`),false);state.debugRows=false;await closeImport();
    for(const width of [1440,390,320]){await page.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});await sleep(80);assert.equal(await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);await capture('history-'+role+'-'+width);}
    await navigate('/store/transactions');await has('Can be analyzed');await has('Excluded from analysis');assert.equal(await page.evaluate("!!document.querySelector('.f04s-list-help')"),false);
    assert.equal(await page.evaluate(`[...document.querySelectorAll('.f04s-details-button')].every(b=>!b.querySelector('svg'))`),true);await sameStyle('.f04s-details-button','sales button');
    assert.equal(await page.evaluate(`/Data Eligibility|Not Eligible|Transaction status/.test(document.querySelector('main').innerText)`),false);
    for(const id of [1,2,3,4,5]){
      await page.evaluate(`document.querySelector('[aria-label="View details for transaction ${id}"]').click()`);await has('FM26-0290');
      await has(id===1?'This sale is available for analysis; it has not necessarily been analyzed.':id===5?'selling price below their unit cost':({2:'Cancelled sales',3:'Refunded sales',4:'Partially refunded sales'})[id]);
      await has('Product analysis');await sameStyle('dialog','sales modal '+id);assert.equal(await page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);await capture('sale-'+role+'-'+id);await closeSale();
    }
    await page.evaluate(`document.querySelector('button[aria-label="Next page"]').click()`);await has('Page 2 of 2');
    for(const path of ['/store/transactions/history','/store/transactions']){
      state.readMode='empty';await navigate(path);await click('Refresh');await has(path.endsWith('history')?'No imports yet':'No transactions yet');
      state.readMode='error';await click('Refresh');await has('The service is temporarily unavailable. Try again later.');assert.equal(await page.evaluate('/HTTP|SQLException|secret_trace/.test(document.querySelector("main").innerText)'),false);
      state.readMode='normal';await click('Try again');await has(path.endsWith('history')?'legacy.csv':'Can be analyzed');
    }
    assert.equal(calls.filter(c=>c.method==='POST'&&c.path.includes('/transactions')).length,before,'Read-only browsing never imports');
    checks.push(role+': shared wording/styles, summaries, analysis evidence, loading/empty/errors/retry, pagination and responsive Details');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);console.log(JSON.stringify({result:'PASS (HTTP fixtures)',checks,realBackendWrites:0,artifacts}));
} catch (error) {
  try { if (page) await capture('failure'); } catch {}
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, artifacts }, null, 2)); process.exitCode = 1;
} finally {
  closing = true; state.holdPost = false;
  if (page) { try { await page.call('Browser.close'); } catch {} page.ws.close(); }
  if (chrome.exitCode === null) await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-f04-browser-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
