// node --import tsx tests/f06.review-scroll.browser.mjs (Vite must be running).
// All /api requests are intercepted before navigation. No real backend writes.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { recommendation, eligibility, legacyEligibility, policy, expiryPage, generation } from './f06.fixtures.ts';
import { requestFixture, runFixture } from './f05.fixtures.ts';
import { storefrontFixture } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir()), profile = mkdtempSync(join(base, 'paspm-f06-complete-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-f06-complete-preview-'));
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
const state = { role: 'MERCHANDISER', storeId: 1, review: 'PENDING_REVIEW', eligibility: 'ELIGIBLE', version: 1, holdList:false, mode: 'normal', hold: false, config: {...policy}, configMode: 'normal', expiryEmpty: false, groupRecords: null };
const session = "(await (window.fixtureAuth ??= import(performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname==='/src/services/authService.ts').name))).authService";
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)}) || [...document.querySelectorAll(".f02-page-position")].some(e=>e.textContent===${JSON.stringify(text)})`, text);
async function openExpiryAlerts(){await until('!!document.querySelector("[data-expiry-notice]")','Permanent expiry notification');await page.evaluate('(()=>{const panel=document.querySelector("[data-expiry-notice]");panel.focus();panel.click();})()');}
async function click(label) {
 if(label==='Generate Recommendations'&&await page.evaluate('!!document.querySelector("dialog #f06-generate-form")')){await page.evaluate('[...document.querySelectorAll("dialog footer button")].find(button=>button.textContent.trim()==="Generate Recommendations")?.click()');return;}

  if(label==='Refresh details'){const selector='button[aria-label="Refresh details"]';await until('!!document.querySelector('+JSON.stringify(selector+':not(:disabled)')+')','Refresh ready');await page.evaluate('document.querySelector('+JSON.stringify(selector)+').click()');return;}

  await until(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.closest('[hidden]')&&!b.disabled)`,'Ready: '+label);
  assert.equal(await page.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.closest('[hidden]'));if(!b||b.disabled)return false;b.click();return true;})()`), true, 'Clickable: ' + label);
}
async function select(id, value) {
  await page.evaluate(`(()=>{const e=document.getElementById(${JSON.stringify(id)});const setter=Object.getOwnPropertyDescriptor(e.tagName==='INPUT'?HTMLInputElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLSelectElement.prototype,'value').set;setter.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));})()`);
}
async function login(role = 'MERCHANDISER', storeId = 1) {
  state.role = role; state.storeId = storeId;
  await page.evaluate(`(async()=>{const auth=${session};auth.endLocal();await auth.authenticate('/api/auth/login',{email:'fixture@example.invalid',password:'fixture-only'});history.pushState({},'','/recommendations?miningRunId=42');dispatchEvent(new PopStateEvent('popstate'));})()`);
  if (role === 'MERCHANDISER') await until("!!document.querySelector('#f06-dashboard-title')", 'workspace mounted');
  if (role === 'STORE_ADMIN') await until("!!document.querySelector('#f06-dashboard-title')", 'Store Admin list mounted');
}
async function dashboard() {

  await until("!!document.querySelector('#f06-dashboard-title')", 'dashboard mounted');
}
async function openDetails(id) {
  if(state.groupRecords) {
    const labels={BUNDLE:'Bundle',CROSS_SELL:'Cross-sell',FBT:'Frequently Bought Together',BANNER:'Banner'};
    const type=state.groupRecords.get(id)?.type;
    if(type&&await page.evaluate('document.querySelector('+JSON.stringify('#f06-type-'+type)+').getAttribute("aria-selected")!=="true"'))await click(labels[type]);
  }
  const selector='button[data-candidate-id="'+id+'"]';await until('Boolean(document.querySelector('+JSON.stringify(selector)+'))','candidate '+id+' ready');
  await page.evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
  await until('document.querySelector("dialog[data-recommendation-detail]")?.dataset.recommendationDetail==='+JSON.stringify(String(id)),'Exact recommendation Details');
}
async function capture(name) { if (!artifacts) return;
  const result = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(result.data, 'base64'));
}

function item(id = 62) {
  const record=state.groupRecords?.get(id),review=record?.reviewStatus??state.review,version=record?.version??state.version;
  const final = review !== 'PENDING_REVIEW';
  return recommendation({ recommendationId: id, storeId: state.storeId, version, reviewStatus: review,
    ...(record?{type:record.type,anchorProductId:record.type==='CROSS_SELL'?31:null}:{}),
    generationEligibility: legacyEligibility(), seasonEnded: true, endedSeasons: [{seasonId:3,name:"Autumn fixture season",endDate:"2026-10-31"}], currentEligibility: eligibility(state.eligibility), readyForConsumption: review === 'APPROVED' && state.eligibility === 'ELIGIBLE',
    reviewedBy: final ? 12 : null, reviewedAt: final ? '2026-11-10T00:00:00Z' : null, reviewReason: null,
    reviewHistory: final ? [{ oldStatus: 'PENDING_REVIEW', newStatus: review, reviewedBy: 12, reviewedAt: '2026-11-10T00:00:00Z', reason: null, resultingVersion: version, eligibilityCheck: legacyEligibility(state.eligibility) }] : []
  });
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!path.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', { requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' }) });
  calls.push({ path, query: url.search, method: request.method, payload: request.postData ? JSON.parse(request.postData) : null });
  let body, responseCode = 200, front;
  if (path === '/api/auth/login') body = { accessToken: 'fixture-only-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-only-csrf' };
  else if (path === '/api/auth/me') body = { userId: 12, name: 'F06 Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: state.storeId, status: 'ACTIVE', emailVerified: true };
  else if (path === '/api/recommendations') {
    if(url.searchParams.has('type'))while(state.holdList&&!closing)await sleep(20);
    assert.equal(url.searchParams.get('miningRunId'),'42');
    const type=url.searchParams.get('type');if(type)assert.ok(['BUNDLE','CROSS_SELL','FBT','BANNER'].includes(type));else{assert.equal(url.searchParams.get('pageSize'),'1');assert.equal(url.searchParams.has('reviewStatus'),false);}
    const p = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('pageSize') || 20);
    const candidates=(state.groupRecords?[...state.groupRecords.keys()].map(id=>item(id)):[item()]).filter(record=>(!type||record.type===type)&&(!url.searchParams.get('reviewStatus')||record.reviewStatus===url.searchParams.get('reviewStatus')));
    body = { items:type?candidates.slice(p*size,(p+1)*size):candidates.slice(0,1), page: p, pageSize: size, totalElements:state.groupRecords?candidates.length:45, ordering:url.searchParams.has('miningRunId')?'RANKED_WITHIN_SOURCE_RUN':'CREATED_DESC' };
  } else if (/^\/api\/recommendations\/\d+$/.test(path)) body = item(Number(path.split('/').at(-1)));
  else if (/^\/api\/recommendations\/\d+\/(approve|reject)$/.test(path)) {
    assert.equal(request.method, 'POST'); assert.equal(state.role, 'MERCHANDISER');
    assert.deepEqual(Object.keys(JSON.parse(request.postData)).sort(), ['expectedVersion']);
    while (state.hold && !closing) await sleep(20);
    if(state.groupRecords) {
      const id=Number(path.split('/').at(-2)),record=state.groupRecords.get(id);
      assert.ok(record);assert.equal(JSON.parse(request.postData).expectedVersion,record.version);
      record.reviewStatus=path.endsWith('/approve')?'APPROVED':'REJECTED';record.version++;body=item(id);
    } else if (state.mode === 'conflict') {
      state.version++; state.eligibility = 'INELIGIBLE'; responseCode = 409; body = { error: 'Inventory changed during review' };
    } else {
      state.review = path.endsWith('/approve') ? 'APPROVED' : 'REJECTED'; state.version++; body = item();
      if (state.mode === 'lost') return page.call('Fetch.failRequest', { requestId, errorReason: 'ConnectionClosed' });
    }
  } else if (path === '/api/layouts/recommendations' && request.method === 'GET') { responseCode = 503; body = { error: 'Layout readiness is unavailable in this fixture' }; }
  else if (path === '/api/recommendations/config') {
    if (request.method === 'PUT') {
      assert.equal(state.role, 'STORE_ADMIN'); const input = JSON.parse(request.postData);
      assert.deepEqual(Object.keys(input).sort(), ['expectedVersion','maxBundleSize','minConfidence','minSupportCount','minSupportRatio','minimumSellableQuantity']);
      assert.ok(Object.values(input).every(v => typeof v === 'number')); assert.equal(input.expectedVersion, state.config.version);
      if (state.configMode === 'conflict') { state.config = {...state.config, version: state.config.version + 1, maxBundleSize: 6}; responseCode = 409; body = { error: 'Store rules changed' }; }
      else { state.config = { ...state.config, ...input, version: state.config.version + 1 }; body = state.config; }
    } else body = state.config;
  } else if (path === '/api/recommendations/expiry-push') {
    assert.equal(request.method, 'GET'); for (const key of url.searchParams.keys()) assert.ok(['productId','page','pageSize'].includes(key));
    const size=Number(url.searchParams.get('pageSize')||20),empty=state.expiryEmpty||url.searchParams.has('productId')&&url.searchParams.get('productId')!=='31';
    body = { ...expiryPage(), page: Number(url.searchParams.get('page') || 0), pageSize:size, totalElements:empty?0:45,
      items:empty?[]:[...expiryPage().items,{...expiryPage().items[0],batchId:32,expiryDate:null,daysToPush:0}].slice(0,size),warnings:['Fixture metadata warning even on empty pages'] };
  } else if (path === '/api/recommendations/generate') { assert.equal(request.method, 'POST'); assert.equal(JSON.parse(request.postData).miningRunId, 42); body = generation; }
  else if (/^\/api\/products\/\d+$/.test(path)) body = { id: Number(path.split('/').at(-1)), name: path.endsWith('/31') ? 'Fixture milk' : 'Fixture bread' };
  else if (path === '/api/mining/requests') body = { items: [requestFixture('COMPLETED', state.storeId)], page: 0, pageSize: 20, totalElements: 1 };
  else if (path === '/api/mining/requests/17/runs') body = [runFixture('COMPLETED', state.storeId)];
  else if (path === '/api/mining/runs/42') body = runFixture('COMPLETED', state.storeId);
  else if (path === '/api/mining/requests/17') body = requestFixture('COMPLETED', state.storeId);
  else if (path === '/api/products') body = { content: [{id:31,name:'Fixture milk',sku:'SKU-31'}], page: Number(url.searchParams.get('page')||0), pageSize: 20, totalElements: 1, totalPages: 1 };
  else if (path === '/api/transactions' || path === '/api/transactions/imports') { assert.equal(request.method,'GET'); body = { content: [], page: 0, pageSize: 20, totalElements: 0 }; }
  else if (['/api/categories','/api/system/stores'].includes(path)) body = [];
  else if (path === '/api/system/mining/config') body = { version: 0, algorithm: null, minUtilMode: null, minUtilValue: null, changedBy: null, changedAt: null };
  else if (path === '/api/utility/config') body = { config: { enableStock: true, enableExpiry: true, enableSeason: true, alpha: 1, beta: 1, gamma: 1, lambda: 0.1, expiryWindowDays: null, version: 1, scoringVersion: 'v1.2' }, lambdaPolicy: { lambdaMin: 0, lambdaMax: 0.5, version: 1 }, lambdaValid: true };
  else if (front = storefrontFixture(path, request.method)) { responseCode = front.status; body = front.body; } else { unexpected.push(path); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  // Source-derived BigDecimal regression, injected as raw JSON tokens before parsing.
  const wire=JSON.stringify(body).replaceAll('"expiryPriorityScore":null','"expiryPriorityScore":0.692307692307692308').replaceAll('40.123456','1234567890123.123456');
  await page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(wire).toString('base64') });
}
async function close(title) { await until('!!document.querySelector('+JSON.stringify('button[aria-label="Close '+title+'"]:not(:disabled)')+')','Close ready');await page.evaluate('document.querySelector('+JSON.stringify('button[aria-label="Close '+title+'"]')+').click()'); await until("!document.querySelector('dialog')", 'panel closed'); }
const writes = () => calls.filter(c => /\/(approve|reject)$/.test(c.path));
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i=0;i<150&&!existsSync(portFile);i++) await sleep(100);
  assert.ok(existsSync(portFile), 'Chrome started');
  const port = readFileSync(portFile,'utf8').split('\n')[0], targets = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const ws = new WebSocket(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
  await new Promise((done,reject)=>{ws.addEventListener('open',done,{once:true});ws.addEventListener('error',reject,{once:true});});
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data=>fixture(data).catch(error=>{if(!closing&&!/Invalid InterceptionId/.test(error.message)) errors.push(error.message);}));
  page.on('Runtime.exceptionThrown', data=>errors.push(data.exceptionDetails.exception?.description||data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable'); await page.call('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  await page.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1080,deviceScaleFactor:1,mobile:false});
  await page.call('Page.navigate',{url:origin+'/login'});
  await until("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')",'session module');
  const cardsSelector='[data-recommendation-card]';
  const cardSelector=id=>'[data-candidate-id="'+id+'"]';
  async function settle(){await page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');}
  async function resetRecords(count=25,filter='') {
    state.groupRecords=new Map(Array.from({length:count},(_,index)=>[100+index,{type:'BUNDLE',reviewStatus:'PENDING_REVIEW',version:1}]));
    state.hold=false;state.holdList=false;state.failList=false;
    await login();await until('document.querySelectorAll("[data-recommendation-card]").length===20','page loaded');
    if(filter)await select('f06-filter-review',filter);
    await until('document.querySelector("#f06-type-panel")?.getAttribute("aria-busy")==="false"','initial reads finished');await settle();
  }
  async function reviewCard(id,action,filter) {
    await page.evaluate(`(()=>{const b=document.querySelector(${JSON.stringify(cardSelector(id))}).closest('article').querySelector('footer button:${action==='reject'?'first':'last'}-child');b.scrollIntoView({block:'center',behavior:'instant'});})()`);await settle();
    const before=await page.evaluate(`(()=>{window.scrollCheck={y:scrollY,root:document.querySelector('[aria-label="Product recommendation cards"]'),nodes:[...document.querySelectorAll('[data-candidate-id]')].filter(b=>b.dataset.candidateId!==${JSON.stringify(String(id))}),samples:[],active:true};const sample=()=>{if(!scrollCheck.active)return;scrollCheck.samples.push({y:scrollY,mounted:scrollCheck.root.isConnected,nodes:scrollCheck.nodes.every(n=>n.isConnected)});requestAnimationFrame(sample)};requestAnimationFrame(sample);return scrollY;})()`);
    state.hold=true;state.holdList=true;
    await page.evaluate(`document.querySelector(${JSON.stringify(cardSelector(id))}).closest('article').querySelector('footer button:${action==='reject'?'first':'last'}-child').click()`);
    await has('Saving...');assert.equal(await page.evaluate('scrollCheck.root.isConnected&&scrollCheck.nodes.every(n=>n.isConnected)'),true);
    assert.equal(state.groupRecords.get(id).reviewStatus,'PENDING_REVIEW','No optimistic decision');
    state.hold=false;await has(action==='approve'?'Recommendation approved':'Recommendation rejected');
    await until('document.querySelector("#f06-type-panel")?.getAttribute("aria-busy")==="true"','background refresh');await settle();
    assert.equal(await page.evaluate('scrollCheck.root.isConnected&&scrollCheck.nodes.every(n=>n.isConnected)'),true,'Unchanged cards retain their DOM identity');
    assert.equal(await page.evaluate('document.querySelector("#f06-type-panel").innerText.includes("Loading recommendations...")'),false,'No full-list loading replacement');
    if(filter)assert.equal(await page.evaluate(`!!document.querySelector(${JSON.stringify(cardSelector(id))})`),false,'Processed card removed from pending filter');
    else assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(cardSelector(id))}).closest('article').querySelector('footer')===null`),true,'Saved card has no decision actions');
    const during=await page.evaluate('scrollY');
    assert.ok(Math.abs(during-before)<=2,'Background scroll remains stable: '+JSON.stringify({before,during,filter,id}));
    state.holdList=false;await until('document.querySelector("#f06-type-panel")?.getAttribute("aria-busy")==="false"','background finished');await settle();
    const result=await page.evaluate('(()=>{scrollCheck.active=false;return {after:scrollY,max:document.documentElement.scrollHeight-innerHeight,samples:scrollCheck.samples}})()');
    assert.ok(result.samples.every(s=>s.mounted&&s.nodes),'No transient grid/card unmount');
    assert.ok(Math.abs(result.after-(filter?Math.min(before,result.max):before))<=2,'Final scroll stays at prior position or nearest valid position: '+JSON.stringify({before,...result,samples:undefined,filter,id}));
    checks.push({id,action,filter:filter||'ALL',before,during,after:result.after});
  }
  for(const width of [1440,390,320]) {
    await page.call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
    for(const filter of ['', 'PENDING_REVIEW']) {
      await resetRecords(25,filter);
      for(const [id,action] of [[100,'approve'],[110,'reject'],[119,'approve']])await reviewCard(id,action,filter);
      assert.equal(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'),true,'No horizontal overflow');
    }
    // A one-item last page disappears after review. The workflow must fetch the preceding page.
    await resetRecords(21,'PENDING_REVIEW');await click('Next');await has('Page 2 of 2');
    await page.evaluate('scrollTo(0,document.documentElement.scrollHeight)');await settle();const lastPageScroll=await page.evaluate('scrollY');state.holdList=true;
    await page.evaluate('document.querySelector("[data-recommendation-card] footer button:last-child").click()');await has('Recommendation approved');
    await settle();assert.ok(Math.abs(await page.evaluate('scrollY')-lastPageScroll)<=2,'Last-page scroll remains stable during a slow refresh');
    state.holdList=false;await until('document.querySelectorAll("[data-recommendation-card]").length===20','clamped last page filled');await settle();
    assert.ok(Math.abs(await page.evaluate('scrollY')-lastPageScroll)<=2,'No scroll jump while clamping the final page');
    assert.equal(await page.evaluate(`!!document.querySelector('nav[aria-label="Recommendation pages"]')`),false,'One page remains');
    assert.equal(state.groupRecords.get(120).reviewStatus,'APPROVED');
    assert.equal(await page.evaluate('document.querySelector("#f06-filter-review").value'),'PENDING_REVIEW');
    // Keep the exact dialog and its independently scrolled content while updating the underlying page.
    for(const detailFilter of ['', 'PENDING_REVIEW']) {
    await resetRecords(25,detailFilter);await page.evaluate(`document.querySelector('[data-candidate-id="110"]').scrollIntoView({block:'center',behavior:'instant'})`);await settle();const pageBeforeDetails=await page.evaluate('scrollY');
    await openDetails(110);await has('Recommended products');
    await page.evaluate('(()=>{document.querySelector("dialog details").open=true;const body=document.querySelector("[data-detail-body]");body.scrollTop=body.scrollHeight})()');await settle();
    await page.evaluate('(()=>{window.savedDialog=document.querySelector("dialog");window.savedBody=document.querySelector("[data-detail-body]")})()');
    assert.ok(await page.evaluate('savedBody.scrollTop')>0,'Details content is scrolled');state.holdList=true;state.hold=true;
    await page.evaluate('[...document.querySelectorAll("dialog footer button")].find(b=>b.textContent==="Reject").click()');await has('Saving...');
    await page.evaluate('savedBody.scrollTop=Math.floor(savedBody.scrollTop/2)');await settle();const dialogBefore=await page.evaluate('savedBody.scrollTop');
    state.hold=false;await has('Recommendation rejected');await settle();
    assert.equal(await page.evaluate('savedDialog===document.querySelector("dialog")&&savedBody===document.querySelector("[data-detail-body]")'),true);
    assert.ok(Math.abs(await page.evaluate('savedBody.scrollTop')-dialogBefore)<=2,'Details scroll is preserved');
    state.holdList=false;await until('!document.querySelector("dialog header button:last-child").disabled','review finished');
    await settle();assert.ok(Math.abs(await page.evaluate('savedBody.scrollTop')-dialogBefore)<=2,'Details scroll remains stable after refresh');
    await capture('details-scroll-'+width+'-'+(detailFilter||'ALL'));await close('recommendation details');await settle();
    const afterClose=await page.evaluate('({y:scrollY,max:document.documentElement.scrollHeight-innerHeight})');assert.ok(Math.abs(afterClose.y-Math.min(pageBeforeDetails,afterClose.max))<=2,'Closing reviewed Details must not focus-scroll to the page heading: '+JSON.stringify({width,detailFilter,pageBeforeDetails,...afterClose}));
    }
    checks.push({width,lastPage:true,detailsScroll:true});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({result:'PASS (HTTP fixtures through real response validation)',checks,realBackendWrites:0,artifacts}));
} catch(error) {
  try{if(page)await capture('failure');}catch{}
  console.log(JSON.stringify({result:'FAIL',error:error.stack,checks,errors,unexpected,artifacts},null,2));process.exitCode=1;
} finally {
  closing=true;state.hold=false;state.holdList=false;
  if(page){try{await page.call('Browser.close');}catch{}page.ws.close();}
  if(chrome.exitCode===null)await Promise.race([new Promise(done=>chrome.once('exit',done)),sleep(2000)]);
  if(chrome.exitCode===null)chrome.kill();
  const target=resolve(profile);
  if(dirname(target)===base&&basename(target).startsWith('paspm-f06-complete-browser-')){try{rmSync(target,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}
}

