// node --import tsx tests/f06.review-toast.browser.mjs (Vite must be running).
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
  } else if(path==='/api/layouts/recommendations'){
    assert.equal(url.searchParams.has('snapshotId'),false);assert.equal(url.searchParams.get('pageSize'),'1');
    const rows=(state.groupRecords?[...state.groupRecords.keys()].map(id=>item(id)):[item()]).filter(row=>row.readyForConsumption);
    body={items:[],page:0,pageSize:1,totalElements:rows.length};
  } else if (path === '/api/recommendations/config') {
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
  await page.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  const toast='[data-f06-review-toast]';
  async function settle(){await page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))');}
  async function visible(kind){await until(`document.querySelector('${toast}')?.matches(':popover-open')&&document.querySelector('${toast}').dataset.kind===${JSON.stringify(kind)}`,'Visible '+kind+' toast');}
  async function verify(kind,inDetails){
    const style=await page.evaluate(`(()=>{const t=document.querySelector('${toast}'),s=getComputedStyle(t),r=t.getBoundingClientRect(),button=t.querySelector('button'),b=button.getBoundingClientRect();return {count:document.querySelectorAll('${toast}').length,title:t.querySelector('p').textContent,subtitle:t.querySelectorAll('p')[1].textContent,bg:s.backgroundColor,border:s.borderTopColor,color:s.color,iconColor:getComputedStyle(t.querySelector('svg')).color,icon:t.querySelector('svg').getAttribute('class'),top:r.top,right:document.documentElement.clientWidth-r.right,inDetails:!!t.closest('dialog'),interactive:document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('button')===button,transition:s.transitionProperty,width:r.width,viewport:innerWidth}})()`);
    assert.equal(style.count,1,'Reuse one toast');assert.equal(style.inDetails,inDetails);assert.equal(style.interactive,true,'Dismiss is reachable above the native modal');
    assert.equal(style.title,kind==='approved'?'Recommendation approved':'Recommendation rejected');
    assert.equal(style.subtitle,kind==='approved'?'The recommendation is ready for layout design if eligible.':'This recommendation will not be used in layout design.');
    assert.equal(style.bg,kind==='approved'?'rgb(237, 245, 240)':'rgb(248, 238, 238)');assert.equal(style.border,kind==='approved'?'rgb(201, 223, 208)':'rgb(232, 208, 208)');
    assert.equal(style.color,kind==='approved'?'rgb(53, 107, 84)':'rgb(166, 61, 64)');assert.equal(style.iconColor,style.color);
    assert.match(style.icon,kind==='approved'?/circle-check/:/circle-x/);assert.ok(Math.abs(style.top-16)<1&&Math.abs(style.right-16)<1,'Viewport top-right, independent of Details bounds: '+JSON.stringify(style));
    assert.ok(style.width<=style.viewport-32);assert.match(style.transition,/opacity/);
  }
  async function dismiss(){
    const point=await page.evaluate(`(()=>{const b=document.querySelector('${toast} button').getBoundingClientRect();return{x:b.x+b.width/2,y:b.y+b.height/2}})()`);
    await page.call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});await page.call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
    await until(`!document.querySelector('${toast}').matches(':popover-open')`,'Dismissed');
    await until(`getComputedStyle(document.querySelector('${toast}')).display==='none'`,'Fade-out finished');
  }
  for(const width of [1440,390,320]){
    await page.call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
    state.groupRecords=new Map(Array.from({length:25},(_,i)=>[100+i,{type:'BUNDLE',reviewStatus:'PENDING_REVIEW',version:1}]));
    await login();await until('document.querySelectorAll("[data-recommendation-card]").length===20','Cards ready');
    await page.evaluate(`document.querySelector('[data-candidate-id="100"]').scrollIntoView({block:'center',behavior:'instant'})`);await settle();const before=await page.evaluate('scrollY');
    state.hold=true;await page.evaluate(`document.querySelector('[data-candidate-id="100"]').closest('article').querySelector('footer button:last-child').click()`);await has('Saving...');
    assert.equal(await page.evaluate(`!!document.querySelector('${toast}:popover-open')`),false,'No success before Backend responds');
    state.hold=false;await visible('approved');await verify('approved',false);await until('document.querySelector("button[data-layout-href]")?.disabled===false','First approved eligible recommendation enables layout');await settle();assert.equal(await page.evaluate('scrollY'),before);
    await capture('toast-approved-'+width);await dismiss();assert.equal(await page.evaluate('scrollY'),before,'Dismiss causes no scrolling');
    await page.evaluate(`document.querySelector('[data-candidate-id="110"]').scrollIntoView({block:'center',behavior:'instant'})`);await openDetails(110);await has('Recommended products');
    await page.evaluate(`(()=>{document.querySelector('dialog details').open=true;const body=document.querySelector('[data-detail-body]');body.scrollTop=Math.floor(body.scrollHeight/2);})()`);await settle();
    const scroll=await page.evaluate(`({page:scrollY,body:document.querySelector('[data-detail-body]').scrollTop})`);
    state.hold=true;await page.evaluate(`[...document.querySelectorAll('dialog footer button')].find(b=>b.textContent==='Reject').click()`);await has('Saving...');
    assert.equal(await page.evaluate(`!!document.querySelector('${toast}:popover-open')`),false);
    state.hold=false;await visible('rejected');await verify('rejected',true);await settle();
    assert.equal(await page.evaluate(`document.querySelector('[data-detail-body]').scrollTop`),scroll.body);assert.equal(await page.evaluate('scrollY'),scroll.page);
    await capture('toast-rejected-details-'+width);await dismiss();assert.equal(await page.evaluate('!!document.querySelector("dialog[open]")'),true,'Dismiss toast keeps Details open');
    await close('recommendation details');
    await page.evaluate(`document.querySelector('[data-candidate-id="101"]').closest('article').querySelector('footer button:last-child').click()`);await visible('approved');const started=Date.now();
    await openDetails(101);await visible('approved');await verify('approved',true);
    await close('recommendation details');await visible('approved');await verify('approved',false);
    await until(`!document.querySelector('${toast}').matches(':popover-open')`,'Automatic dismissal');const elapsed=Date.now()-started;
    assert.ok(elapsed>=2600&&elapsed<3800,'Single 3-second timer survives opening/closing Details: '+elapsed);
    await until(`getComputedStyle(document.querySelector('${toast}')).display==='none'`,'Automatic fade-out finished');
    checks.push({width,approved:true,rejected:true,modalTopLayer:true,dismiss:true,autoDismissMs:elapsed,scrollStable:true});
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({result:'PASS (HTTP fixtures)',checks,realBackendWrites:0,artifacts}));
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

