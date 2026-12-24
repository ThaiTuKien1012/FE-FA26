// node --import tsx tests/f06.details-redesign.browser.mjs (Vite must be running).
// All /api requests are intercepted before navigation. No real backend writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { recommendation, eligibility, policy } from './f06.fixtures.ts';
import { requestFixture, runFixture } from './f05.fixtures.ts';
import { storefrontFixture } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir()), profile = mkdtempSync(join(base, 'paspm-f06-browse-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-f06-browse-preview-'));
const chrome = spawn(process.env.F06_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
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
const state = { role: 'MERCHANDISER', storeId: 1, listStatus: 200, detailStatus: 200, empty: false, holdList: false, network: false, ready: false, availability: null, reviewStatus: 'APPROVED', namesUnavailable: false, visual:false, longNames:false, noImages:false };
const session = "(await (window.fixtureAuth ??= import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name))).authService";
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)}) || [...document.querySelectorAll(".f02-page-position")].some(e=>e.textContent===${JSON.stringify(text)})`, text);
async function click(label) {
  if(label==='Refresh details'){const selector='button[aria-label="Refresh details"]';await until('!!document.querySelector('+JSON.stringify(selector+':not(:disabled)')+')','Refresh ready');await page.evaluate('document.querySelector('+JSON.stringify(selector)+').click()');return;}

  assert.equal(await page.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.closest('[hidden]'));if(!b||b.disabled)return false;b.click();return true;})()`), true, 'Clickable: ' + label);
}
async function select(id, value) {
  await page.evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});const setter=Object.getOwnPropertyDescriptor(e.tagName==='INPUT'?HTMLInputElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLSelectElement.prototype,'value').set;setter.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
}
async function login(role = 'MERCHANDISER', storeId = 1) {
  state.role = role; state.storeId = storeId;
  await page.evaluate(`(async()=>{const auth=${session};auth.endLocal();await auth.authenticate('/api/auth/login',{email:'fixture@example.invalid',password:'fixture-only'});history.pushState({},'','/recommendations?miningRunId=42');dispatchEvent(new PopStateEvent('popstate'));})()`);
  if (role === 'MERCHANDISER') {
    await until("!!document.querySelector('#f06-dashboard-title')", 'workspace mounted');

  }
  if (role === 'STORE_ADMIN') await until("!!document.querySelector('#f06-dashboard-title')", 'Store Admin list mounted');
}
async function dashboard() {

  await until("!!document.querySelector('#f06-dashboard-title')", 'dashboard mounted');
}
const types=['BUNDLE','CROSS_SELL','FBT','BANNER'];
async function chooseType(type) {
  await page.evaluate('document.querySelector('+JSON.stringify('#f06-type-'+type)+').click()');
  await until('document.querySelector('+JSON.stringify('#f06-type-'+type)+')?.getAttribute("aria-selected")==="true"&&document.querySelector("#f06-type-panel")?.getAttribute("aria-busy")==="false"','type '+type+' loaded');
}
async function openDetails(id) {
  const type=types[Math.floor(id/1000)]??'BUNDLE';
  if(await page.evaluate('document.querySelector('+JSON.stringify('#f06-type-'+type)+')?.getAttribute("aria-selected")!=="true"'))await chooseType(type);
  const selector='button[data-candidate-id="'+id+'"]';await until('Boolean(document.querySelector('+JSON.stringify(selector)+'))','candidate ready');
  await page.evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  await until('document.querySelector("dialog")?.dataset.recommendationDetail==='+JSON.stringify(String(id))+'&&!!document.querySelector("dialog [aria-label=\\"Historical purchase evidence\\"]")','Exact Details response');
}
async function closeDetails() {
  await page.evaluate('document.querySelector("[aria-label=\\"Close recommendation details\\"]").click()');await until('!document.querySelector("dialog")','Details closed');
}
async function capture(name,selector) { if (!artifacts) return;
  const clip=selector?await page.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return {x:Math.floor(r.left+scrollX)-8,y:Math.floor(r.top+scrollY)-8,width:Math.ceil(r.width)+16,height:Math.ceil(r.height)+16,scale:1};})()`):undefined;
  const result = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(result.data, 'base64'));
}
function item(id,storeId) {
 const local=id%1000,type=types[Math.floor(id/1000)]??'BUNDLE',pending=state.reviewStatus==='PENDING_REVIEW';
 const generation=eligibility(),current=eligibility(state.availability??(state.ready?'ELIGIBLE':'INELIGIBLE'));
 const reference=type==='BUNDLE';
 const productIds=type==='BANNER'&&local%2===0?[31]:[31,32];
 generation.products=generation.products.filter(product=>productIds.includes(product.productId))
  .map(product=>({...product,sellableQuantity:reference?(product.productId===31?181:45):(product.productId===31?12:18),
   expiryPriorityScore:!reference&&product.productId===31?0.692308:0,...(reference?{expiryStatus:'AVAILABLE',warnings:[]}:{})}));
 current.checkedAt='2026-11-08T03:45:00Z';
 current.products=current.products.filter(product=>productIds.includes(product.productId)).reverse()
  .map(product=>({...product,sellableQuantity:reference?(product.productId===31?150:45):(product.productId===31?3:0),
   expiryPriorityScore:reference?0:product.productId===31?0.41568:null,
   status:reference||product.productId===31?'ELIGIBLE':'INELIGIBLE',warnings:reference||product.productId===31?[]:['NO_SELLABLE_BATCH'],
   ...(reference?{expiryStatus:'AVAILABLE'}:{})}));
 if(reference){generation.warnings=[];current.warnings=[];current.status='ELIGIBLE';}
 return recommendation({recommendationId:id,storeId,type,anchorProductId:type==='CROSS_SELL'?(local%2?32:31):null,productIds:type==='BANNER'&&local%2===0?[31]:[31,32],reviewStatus:state.reviewStatus,version:pending?1:2,
  reviewedBy:pending?null:7,reviewedAt:pending?null:'2026-11-07T00:00:00Z',reviewReason:pending?null:'Reviewed frozen evidence',readyForConsumption:state.ready,inventoryChanged:true,generationEligibility:generation,currentEligibility:current,
  seasonEnded:true,endedSeasons:[{seasonId:4,name:type==='CROSS_SELL'?'Autumn breakfast promotion':'Autumn promotion',endDate:'2026-10-31'},...(type==='FBT'?[{seasonId:5,name:'Back-to-school season',endDate:'2026-10-22'}]:[])],
  explanation:['Rule F06 / policy 1','Completed mining run 42, pattern 82, immutable snapshot 2','Historical support=2/6; confidence=null'],
  ...(local%2?{}:{evidence:{totalTransactions:0,supportCount:null,supportRatio:null,anchorSupportCount:null,confidence:null,status:'EVIDENCE_UNAVAILABLE'}}),
  reviewHistory:pending?[]:[{oldStatus:'PENDING_REVIEW',newStatus:state.reviewStatus,reviewedBy:7,reviewedAt:'2026-11-07T00:00:00Z',reason:'Reviewed frozen evidence',resultingVersion:2,eligibilityCheck:eligibility()}]
 });
}
function visualItems(pageIndex=0,type='BUNDLE') {
 const first=recommendation({storeId:state.storeId}),offset=pageIndex*20;
 const records=type==='BUNDLE'?[{...first,recommendationId:62+offset},{...first,recommendationId:67+offset,policy:{...first.policy,version:2}}]
 :type==='CROSS_SELL'?[{...first,recommendationId:1063+offset,type,anchorProductId:31,evidence:{...first.evidence,anchorSupportCount:4,confidence:0.5}},{...first,recommendationId:1064+offset,type,anchorProductId:32,evidence:{...first.evidence,anchorSupportCount:3,confidence:0.666667}}]
 :type==='FBT'?[{...first,recommendationId:2066+offset,type}]:[{...first,recommendationId:3065+offset,type,productIds:[31]}];
 return records.map((record,index)=>({...record,rank:pageIndex*20+index+1}));
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname;
  // Background Login video is unrelated to these fixture-only UI checks.
  if (path.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!path.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  calls.push({ path, query: url.search, method: request.method });
  let body, responseCode = 200, front;
  const storeId = state.storeId;
  if (path === '/api/auth/login') body = { accessToken: 'fixture-only-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-only-csrf' };
  else if (path === '/api/auth/me') body = { userId: 12, name: 'F06 Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/recommendations/expiry-push') body={items:[],page:Number(url.searchParams.get('page')||0),pageSize:Number(url.searchParams.get('pageSize')||20),totalElements:0,asOfDate:'2026-11-26',timeZone:'Asia/Ho_Chi_Minh',checkedAt:'2026-11-25T17:00:00Z',warnings:[]};
  else if (path === '/api/recommendations') {
    if (state.network) return page.call('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    for (const key of url.searchParams.keys()) assert.ok(['page', 'pageSize', 'miningRunId', 'snapshotId', 'type', 'reviewStatus'].includes(key));
    assert.equal(url.searchParams.get('miningRunId'),'42','Library must stay run-scoped');
    const pageIndex = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('pageSize') || 20);
    const availability=!url.searchParams.has('type'),type=url.searchParams.get('type')||'BUNDLE';assert.ok(types.includes(type));assert.equal(url.searchParams.has('snapshotId'),false,'No manually entered snapshot filter');
    if(availability){assert.equal(size,1);assert.equal(url.searchParams.has('reviewStatus'),false);}
    const offset=types.indexOf(type)*1000;
    let items=state.empty?[]:[item(offset+62+pageIndex*size,storeId),item(offset+63+pageIndex*size,storeId)].map((record,index)=>({...record,rank:pageIndex*size+index+1}));
    if(state.visual)items=visualItems(pageIndex,type);
    if(url.searchParams.has('reviewStatus'))items=items.filter(record=>record.reviewStatus===url.searchParams.get('reviewStatus'));
    body=availability?{items:[item(62,storeId)],page:0,pageSize:1,totalElements:state.visual?100:45,ordering:'RANKED_WITHIN_SOURCE_RUN'}:{items,page:pageIndex,pageSize:size,totalElements:items.length?(state.visual?25:45):0,ordering:'RANKED_WITHIN_SOURCE_RUN'};
    while (state.holdList && !closing) await sleep(20);
    responseCode = state.listStatus;
    if (responseCode !== 200) body = { error: responseCode === 409 ? 'Rank scope exceeds 10000 candidates' : 'Controlled list failure' };
  } else if (/^\/api\/recommendations\/\d+$/.test(path)) {
    responseCode = state.detailStatus; body = responseCode === 200 ? (state.visual?[0,1].flatMap(page=>types.flatMap(type=>visualItems(page,type))).find(row=>row.recommendationId===Number(path.split('/').at(-1))):item(Number(path.split('/').at(-1)), storeId)) : { error: 'Recommendation not found' };
  } else if (state.visual&&/^\/api\/products\/\d+\/image$/.test(path)){
    const ok=path.includes('/31/');return page.call('Fetch.fulfillRequest',{requestId,responseCode:ok?200:404,responseHeaders:[{name:'Content-Type',value:ok?'image/png':'application/json'}],body:ok?'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=':Buffer.from('{}').toString('base64')});
  } else if (/^\/api\/products\/\d+$/.test(path)) {
    responseCode = state.namesUnavailable ? 404 : 200;
    body = state.namesUnavailable ? { error: 'Product not found' } : { id: Number(path.split('/').at(-1)), name: (path.endsWith('/31') ? 'Ngũ cốc dinh dưỡng - túi 1kg' : 'Nấm rơm đóng hộp - hộp 400g')+(state.longNames?' extra long product description '+('ExtraLongWordWithoutSpaces'.repeat(8)):''),...(state.visual&&!state.noImages?{imageUrl:'/api/products/'+path.split('/').at(-1)+'/image'}:{}) };
  }
  else if (path === '/api/layouts/recommendations' && request.method === 'GET') { responseCode = 503; body = { error: 'Layout readiness is unavailable in this fixture' }; }
  else if (path === '/api/recommendations/config') body = policy;
  else if (path === '/api/mining/runs/42') body=runFixture('COMPLETED',storeId);
  else if (path === '/api/mining/requests/17') body=requestFixture('FAILED',storeId);
  else if (path === '/api/mining/requests') body = { items: [{ ...requestFixture('FAILED', storeId), comparisonStatus: 'FAILED' }], page: 0, pageSize: 20, totalElements: 1 };
  else if (path === '/api/mining/requests/17/runs') body = [runFixture('COMPLETED', storeId), { ...runFixture('FAILED', storeId), runId: 43 }];
  else if (path === '/api/products') body = { content: [], page: 0, pageSize: 20, totalElements: 0, totalPages: 0 };
  else if (['/api/categories', '/api/system/stores'].includes(path)) body = [];
  else if (path === '/api/system/mining/config') body = { version: 0, algorithm: null, minUtilMode: null, minUtilValue: null, changedBy: null, changedAt: null };
  else if (path === '/api/utility/config') body = { config: { enableStock: true, enableExpiry: true, enableSeason: true, alpha: 1, beta: 1, gamma: 1, lambda: 0.1, expiryWindowDays: null, version: 1, scoringVersion: 'v1.2' }, lambdaPolicy: { lambdaMin: 0, lambdaMax: 0.5, version: 1 }, lambdaValid: true };
  else if (front = storefrontFixture(path, request.method)) { responseCode = front.status; body = front.body; } else { unexpected.push(path); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  if (path !== '/api/auth/login') assert.equal(request.method, 'GET', 'Phase 2B must not write');
  // Source-derived BigDecimal regression, injected as raw JSON tokens before parsing.
  const wire=JSON.stringify(body).replaceAll('"expiryPriorityScore":0.692308','"expiryPriorityScore":0.692307692307692308').replaceAll('40.123456','1234567890123.123456');
  await page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(wire).toString('base64') });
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
  await login();await until("[...document.querySelectorAll('strong')].some(el=>el.textContent==='45')",'server result count');
  for(const type of ['BUNDLE','CROSS_SELL','FBT','BANNER']){
   await chooseType(type);const id=await page.evaluate('Number(document.querySelector("[data-candidate-id]").dataset.candidateId)');await openDetails(id);await has('Recommended products');await has('Analysis information');
   assert.equal(await page.evaluate('!!document.querySelector("dialog textarea")||document.querySelector("dialog").textContent.includes("Review History")'),false);
   const section='dialog[open] [data-recommendation-analysis]';
   assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(section)}).open`),false,'Analysis starts collapsed for '+type);
   await page.evaluate(`document.querySelector(${JSON.stringify(section)}).querySelector('summary').click()`);
   assert.equal(await page.evaluate(`(()=>{
     const analysis=document.querySelector(${JSON.stringify(section)}),milk=analysis.querySelector('[data-product-at-generation="31"]');
     const rows=[...milk.querySelectorAll('dl [data-generation-metric]')];
     const values=rows.map(row=>[...row.querySelectorAll('[data-saved-value],[data-current-value]')].map(value=>value.textContent));
     const bread=analysis.querySelector('[data-product-at-generation="32"]');
     const milkAvailability=milk.querySelector('header [data-generation-metric="Availability"]');
     const breadAvailability=bread?.querySelector('header [data-generation-metric="Availability"]');
     const badgeBounds=milkAvailability.getBoundingClientRect(),titleBounds=milk.querySelector('header h5').getBoundingClientRect();
     const captureTime=analysis.querySelectorAll('time[dateTime="2026-11-06T17:00:01Z"]');
     const reference=${type==='BUNDLE'};
     const stockBadge=row=>[...row.querySelectorAll('span')].some(span=>span.textContent==='Stock changed');
     const scoreBounds=rows[0].getBoundingClientRect(),stockBounds=rows[1].getBoundingClientRect();
     const delta=reference?[['0'],['181 units','150 units']]:[['0.6923','0.4157'],['12 units','3 units']];
     return analysis.open&&analysis.innerText.includes('Product information at generation')&&analysis.innerText.includes('1,234,567,890,123.123456')&&analysis.innerText.includes('31/10/2026')
       &&JSON.stringify(values)===JSON.stringify(delta)&&scoreBounds.top===stockBounds.top&&Math.abs(scoreBounds.width-stockBounds.width)<=1
       &&!milk.querySelector('[class~="border-t"]')&&!stockBadge(rows[0])&&stockBadge(rows[1])
       &&captureTime.length===1&&!!rows[0].querySelector('time')===!reference&&rows[1].querySelector('time')
       &&rows.length===2&&badgeBounds.left>=titleBounds.right&&Math.abs(badgeBounds.top-titleBounds.top)<=1
       &&milkAvailability.querySelector('[data-saved-value] [data-status="ELIGIBLE"]')&&!milkAvailability.querySelector('[data-current-value],time')
       &&(reference?bread?.innerText.includes('45 units')&&!bread.querySelector('[data-current-value],time')&&!stockBadge(bread):bread?bread.innerText.includes('0 units')&&bread.innerText.includes('Unavailable')&&analysis.innerText.includes('No sellable stock is currently available.')
         &&breadAvailability?.querySelector('[data-current-value] [data-status="INELIGIBLE"]')&&breadAvailability.querySelector('time'):true)
       &&!/policy 1|pattern 82|snapshot 2|confidence=null/.test(analysis.innerText);
   })()`),true,'Comparison data and compact warnings for '+type);
   for(const width of [320,390,820,1440]){await page.call('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:width<768});assert.equal(await page.evaluate('(()=>{const d=document.querySelector("dialog"),buttons=[...d.querySelectorAll("footer button")];return d.getBoundingClientRect().width<=800&&d.scrollWidth<=d.clientWidth+1&&buttons.every(b=>b.getBoundingClientRect().height===44&&b.getBoundingClientRect().width<=132);})()'),true);}
   for(const width of [320,390,1440]){
    await page.call('Emulation.setDeviceMetricsOverride',{width,height:950,deviceScaleFactor:1,mobile:width<768});
    await page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');
    const overflow=await page.evaluate(`(()=>{
     const a=document.querySelector(${JSON.stringify(section)}),body=a.closest('[data-detail-body]');
     return [body,a,...a.querySelectorAll('[data-generation-metric] dd,[data-generation-metric="Availability"]')].filter(el=>el.scrollWidth>el.clientWidth+1)
       .map(el=>({element:el.tagName,text:el.textContent.slice(0,90),width:el.clientWidth,scroll:el.scrollWidth}));
    })()`);
    assert.deepEqual(overflow,[],'Expanded analysis fits '+width+'px for '+type);
   }
   await page.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1350,deviceScaleFactor:1,mobile:false});
   await page.evaluate(`document.querySelector(${JSON.stringify(section)}).scrollIntoView({block:'center'})`);
   await capture('analysis-'+type,section);
   if(type==='BUNDLE')await capture('product-information-reference',section+' [aria-label="Product information at generation"]');
   await closeDetails();
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);console.log(JSON.stringify({result:'PASS (fixtures)',types:4,widths:[320,390,820,1440],artifacts}));
} catch (error) {
  try { if (page) await capture('failure'); } catch {}
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, artifacts }, null, 2)); process.exitCode = 1;
} finally {
  closing = true; state.holdList = false;
  if (page) { try { await page.call('Browser.close'); } catch {} page.ws.close(); }
  if (chrome.exitCode === null) await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-f06-browse-browser-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
