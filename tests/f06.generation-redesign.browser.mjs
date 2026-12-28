// Run with Vite serving locally: node --import tsx tests/f06.browser.mjs
// All API traffic is intercepted. This tests browser integration with fixtures,
// never a real backend, account, mining submission or recommendation write.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { conversionRequestFixture, conversionRunFixture, progressFixture } from './f05.fixtures.ts';
import { expiryPage, generation, policy, recommendation, runSummary } from './f06.fixtures.ts';
import { storefrontFixture } from './storefront.fixtures.ts';

const origin = process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const base = resolve(tmpdir());
const profile = mkdtempSync(join(base, 'paspm-f06-browser-'));
const artifacts = process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base, 'paspm-f06-preview-'));
const chrome = spawn(process.env.F06_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(done => setTimeout(done, ms));
class CDP {
  id = 0; pending = new Map(); handlers = new Map();
  constructor(ws) {
    this.ws = ws;
    ws.addEventListener('message', event => {
      const data = JSON.parse(event.data);
      if (data.id) {
        const pending = this.pending.get(data.id); if (!pending) return;
        this.pending.delete(data.id);
        data.error ? pending.reject(new Error(data.error.message)) : pending.resolve(data.result);
      } else for (const handler of this.handlers.get(data.method) || []) void handler(data.params);
    });
  }
  call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 15000);
      this.pending.set(id, { resolve: result => { clearTimeout(timer); resolve(result); }, reject: error => { clearTimeout(timer); reject(error); } });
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
const calls = [], unexpected = [], errors = [], checks = [];
const state = { noTransactions: false, role: 'MERCHANDISER', storeId: 1, mode: 'normal', noRequests: false, holdWrite: false, holdHistory: false, runStatus: 'COMPLETED', savedEmpty:false, holdRun:null, multiRuns:false, patternTotal:25, holdAvailability:false, availabilityStatus:200, holdCounts:false };
const session = "(await (window.fixtureAuth ??= import(performance.getEntriesByType('resource').find(e => new URL(e.name).pathname === '/src/services/authService.ts').name))).authService";
async function until(expression, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) { if (await page.evaluate(expression)) return; await sleep(40); }
  throw new Error('UI timeout: ' + label);
}
const has = text => until(`document.body.innerText.includes(${JSON.stringify(text)})`, text);
async function click(label) {
 if(label==='Generate Recommendations'&&await page.evaluate('!!document.querySelector("dialog #f06-generate-form")')){await page.evaluate('[...document.querySelectorAll("dialog footer button")].find(button=>button.textContent.trim()==="Generate Recommendations")?.click()');return;}

  await until('[...document.querySelectorAll("button")].some(b=>b.innerText.trim()==='+JSON.stringify(label)+'&&!b.disabled)','button '+label);
  const clicked = await page.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()===${JSON.stringify(label)});if(!b||b.disabled)return false;b.click();return true;})()`);
  assert.equal(clicked, true, 'Clickable button: ' + label);
}
async function navigate(path) {
  await page.evaluate('history.pushState({},"",'+JSON.stringify(path)+');dispatchEvent(new PopStateEvent("popstate"))');
}
async function select(id,value) {
  await page.evaluate('(()=>{const e=document.getElementById('+JSON.stringify(id)+');const p=e.tagName==="SELECT"?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,"value").set.call(e,'+JSON.stringify(value)+');e.dispatchEvent(new Event(e.tagName==="SELECT"?"change":"input",{bubbles:true}));})()');
}
async function login(role='MERCHANDISER',storeId=1,runId=null) {
  state.role=role;state.storeId=storeId;
  await page.evaluate('(async()=>{const auth='+session+';auth.endLocal();await auth.authenticate("/api/auth/login",{email:"fixture@example.invalid",password:"fixture-only"});})()');
  await navigate('/recommendations'+(runId===null?'':'?miningRunId='+runId));
  if(['MERCHANDISER','STORE_ADMIN'].includes(role))await until('!!document.querySelector("#f06-dashboard-title,#f06-ranked-source-title")','Recommendations workspace');
}
async function chooseSource(requestId=17,runId=42){
   const selector='[data-select-analysis="'+requestId+'"]';await until('!!document.querySelector('+JSON.stringify(selector)+')','Analysis row');await page.evaluate('document.querySelector('+JSON.stringify(selector)+').click()');
   const run='[data-select-run="'+runId+'"]';await until('!!document.querySelector('+JSON.stringify(run)+')||(!document.querySelector("[data-analysis-picker]")&&!!document.querySelector('+JSON.stringify('[data-selected-run="'+runId+'"]')+'))','Auto selected or explicit completed result');
   if(await page.evaluate('!!document.querySelector('+JSON.stringify(run)+')'))await page.evaluate('document.querySelector('+JSON.stringify(run)+').click()');await until('!!document.querySelector("[data-recommendation-card]")','Recommendation card loaded');
   assert.equal(await page.evaluate('(()=>{const selected=document.querySelector("[data-selected-run]");const button=document.querySelector("button[data-layout-href]");return button?.dataset.layoutHref===`/layouts-campaigns?snapshotId=${selected.dataset.selectedSnapshot}&miningRunId=${selected.dataset.selectedRun}`})()'), true, 'F06 offers direct F07 navigation with the selected snapshot and run');
  }
async function selectCompleted() {
  if(!await page.evaluate('!!document.querySelector("[aria-label=\\"Selected analysis\\"]")'))await chooseSource();
  await click('Generate Recommendations');await until('!!document.querySelector("#f06-generate-form")','Selected source reused for generation');
}
async function signInThroughForm() {
  await until('!!document.querySelector("#identifier")','Sign-in form');await select('identifier','fixture@example.invalid');await select('passcode','Fixture-password-2026!');
  await page.evaluate('document.querySelector("#identifier").closest("form").requestSubmit()');
}
async function capture(name,selector) { if (!artifacts) return;
  const clip=selector?await page.evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return {x:Math.floor(r.left+scrollX),y:Math.floor(r.top+scrollY),width:Math.floor(r.width),height:Math.ceil(r.height),scale:1};})()`):undefined;
  const screenshot = await page.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(screenshot.data, 'base64'));
}
function fixtureRecommendation(overrides) {
  const saved=recommendation();
  return recommendation({storeId:state.storeId,reviewStatus:state.approved||state.mode==='reused'?'APPROVED':'PENDING_REVIEW',
    version:state.ineligible?2:1,readyForConsumption:!!state.approved&&!state.ineligible,
    currentEligibility:state.ineligible?{...saved.currentEligibility,status:'INELIGIBLE'}:saved.currentEligibility,...overrides});
}
async function fixture({ requestId, request }) {
  const url = new URL(request.url);
  // Background Login video is unrelated to these fixture-only UI checks.
  if (url.pathname.startsWith('/videos/')) return page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
  if (!url.pathname.startsWith('/api/')) return page.call(url.origin === origin ? 'Fetch.continueRequest' : 'Fetch.failRequest', {
    requestId, ...(url.origin === origin ? {} : { errorReason: 'BlockedByClient' })
  });
  calls.push({ path: url.pathname, query:url.search,method: request.method, body: request.postData });
  let responseCode = 200, body, front;
  const source = { ...conversionRequestFixture('WHOLE_UNIT_HALF_UP', 'FAILED', state.storeId), comparisonStatus: 'FAILED' };
  const run = { ...conversionRunFixture('WHOLE_UNIT_HALF_UP', state.runStatus, state.storeId), patternCount: 8 };
  if (['/api/auth/login','/api/auth/refresh'].includes(url.pathname)) body = { accessToken: 'fixture-access', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
  else if (url.pathname === '/api/auth/me') body = { userId: 12, name: 'F06 Fixture', email: 'fixture@example.invalid', roleCode: state.role, storeId: state.storeId, status: 'ACTIVE', emailVerified: true };
  else if (url.pathname === '/api/mining/requests') {
    while (state.holdHistory && !closing) await sleep(20);
    const p=Number(url.searchParams.get('page')||0);body={items:state.noRequests?[]:p===0?[{...source,requestId:17},{...source,requestId:18,createdAt:'2026-11-25T15:46:00Z'}]:[{...source,requestId:101}],page:p,pageSize:20,totalElements:state.noRequests?0:45};
  } else if (/^\/api\/mining\/requests\/\d+\/progress$/.test(url.pathname)) body={...progressFixture('FAILED',state.storeId),requestId:Number(url.pathname.split('/').at(-2))};
  else if (/^\/api\/mining\/requests\/\d+$/.test(url.pathname)) body={...source,requestId:Number(url.pathname.split('/').at(-1))};
  else if (/^\/api\/mining\/requests\/\d+\/runs$/.test(url.pathname)) {const id=Number(url.pathname.split('/').at(-2));body=id===18?[{...run,requestId:18,runId:180,status:'RUNNING'}]:[{...run,requestId:id,runId:id===101?902:42,patternCount:87,completedAt:'2026-11-25T15:46:00Z'},...(state.multiRuns?[{...run,requestId:id,runId:43,patternCount:123,completedAt:'2026-11-25T16:00:00Z'}]:[])];}
  else if (/^\/api\/mining\/runs\/\d+\/patterns$/.test(url.pathname)) {const runId=Number(url.pathname.split('/').at(-2)),p=Number(url.searchParams.get('page')||0),size=Number(url.searchParams.get('pageSize')||20);body={items:Array.from({length:Math.max(0,Math.min(size,state.patternTotal-p*size))},(_,i)=>({patternId:900+p*size+i,runId,productIds:[31,32],utility:40.123456,utilitySpmf:1,patternSize:2,supportCount:null})),page:p,pageSize:size,totalElements:state.patternTotal};}
  else if (/^\/api\/mining\/runs\/\d+$/.test(url.pathname)) {
    const id=Number(url.pathname.split('/').at(-1));while(state.holdRun===id&&!closing)await sleep(20);
    if(id===777){responseCode=404;body={error:'Run not found'};}
    else body={...run,runId:id,requestId:id===902?101:17,storeId:id===778?state.storeId+1:state.storeId,status:id===779?'RUNNING':state.runStatus};
  }
  else if (/^\/api\/products\/\d+$/.test(url.pathname)) body = { id: Number(url.pathname.split('/').at(-1)), name: url.pathname.endsWith('/31') ? 'Fixture milk' : 'Fixture bread' };
  else if (url.pathname === '/api/recommendations/summary') body = { ...runSummary(), miningRunId: Number(url.searchParams.get('miningRunId')) };
  else if (url.pathname === '/api/recommendations/config') body = policy;
  else if (url.pathname === '/api/layouts/recommendations') {
    assert.deepEqual(Object.fromEntries(url.searchParams),{miningRunId:'42',snapshotId:'2',page:'0',pageSize:'1'});
    const ready=state.approved&&!state.ineligible;
    body={items:ready?[{recommendationId:62,snapshotId:2,type:'BUNDLE',productIds:[31,32],utility:40.123456,version:1,anchorProductId:null}]:[],
      page:0,pageSize:1,totalElements:ready?1:0};
  }
  else if (url.pathname === '/api/recommendations/expiry-push') {
    const data=expiryPage();
    const items=url.searchParams.get('productId')==='32'?[]:data.items;
    body={...data,items,totalElements:items.length,page:Number(url.searchParams.get('page')||0),pageSize:Number(url.searchParams.get('pageSize')||20)};
  }
  else if (url.pathname === '/api/recommendations/62' && request.method === 'GET') {
    while(state.holdDetail&&!closing)await sleep(20);
    if(state.changeEligibilityOnDetail){state.ineligible=true;state.changeEligibilityOnDetail=false;}
    body=fixtureRecommendation({rank:null});
  }
  else if (url.pathname === '/api/recommendations') {
    const runId=Number(url.searchParams.get('miningRunId'));assert.ok(Number.isSafeInteger(runId)&&runId>0,'No unscoped Library request');
    if(url.searchParams.has('type')&&url.searchParams.get('pageSize')==='1'){assert.ok([null,'APPROVED'].includes(url.searchParams.get('reviewStatus')),'Type counts are unfiltered or Approved-only');assert.equal(url.searchParams.get('page'),'0');while(state.holdCounts&&!closing)await sleep(20);}
    const requestedType=url.searchParams.get('type')||'BUNDLE';assert.ok(['BUNDLE','CROSS_SELL','FBT','BANNER'].includes(requestedType));
    if(!url.searchParams.has('type')){
      const keys=['miningRunId','page','pageSize'];
      if(url.searchParams.has('reviewStatus')){
        assert.ok(['APPROVED','PENDING_REVIEW'].includes(url.searchParams.get('reviewStatus')));
        keys.push('reviewStatus');
      }
      assert.deepEqual([...url.searchParams.keys()].sort(),keys);
    }
    if(!url.searchParams.has('type'))assert.equal(url.searchParams.get('pageSize'),'1');
    const record=fixtureRecommendation({type:requestedType,anchorProductId:requestedType==='CROSS_SELL'?31:null,sources:recommendation().sources.map(source=>({...source,runId})),rank:1});
    const empty=state.savedEmpty||url.searchParams.get('type')==='BANNER'||url.searchParams.has('reviewStatus')&&url.searchParams.get('reviewStatus')!==record.reviewStatus;
    body={items:empty?[]:[record],page:Number(url.searchParams.get('page')||0),pageSize:Number(url.searchParams.get('pageSize')||20),totalElements:empty?0:1,ordering:'RANKED_WITHIN_SOURCE_RUN'};
    if(!url.searchParams.has('type')){while(state.holdAvailability&&!closing)await sleep(20);responseCode=state.availabilityStatus;if(responseCode!==200)body={error:'Controlled availability failure'};}
  }
  else if (url.pathname === '/api/recommendations/generate') {
    assert.equal(request.method, 'POST');
    const input = JSON.parse(request.postData); assert.equal(input.miningRunId,42);
    assert.deepEqual(Object.keys(input).sort(), ['miningRunId', 'types']);
    assert.equal(new Set(input.types).size, input.types.length);
    while (state.holdWrite && !closing) await sleep(20);
    if (state.mode === 'tooMany') {responseCode=409;body={error:'Generation exceeds the 10000 candidate safety limit; request fewer types'};}
    else if (state.mode === 'conflict') { responseCode = 409; body = { error: 'Frozen mining source is inconsistent or unavailable' }; }
    else if(state.mode==='lost'){state.savedEmpty=false;return page.call('Fetch.failRequest',{requestId,errorReason:'Failed'});}
    else {body = state.mode === 'empty' ? { ...generation, createdCount: 0, reusedCount: 0, recommendationIds: [], skipped: [] } : state.mode==='reused'?{...generation,createdCount:0,reusedCount:1}:generation;state.savedEmpty=state.mode==='empty';}
  } else if (url.pathname === '/api/products') body = { content: [], page: 0, pageSize: 20, totalElements: 0, totalPages: 0 };
  else if (url.pathname === '/api/transactions') body = { content: state.noTransactions ? [] : [{ transactionId: 1 }], page: 0, pageSize: 1, totalElements: state.noTransactions ? 0 : 5 };
  else if (url.pathname === '/api/categories' || url.pathname === '/api/system/stores') body = [];
  else if (url.pathname === '/api/system/mining/config') body = { version: 0, algorithm: null, minUtilMode: null, minUtilValue: null, changedBy: null, changedAt: null };
  else if (url.pathname === '/api/utility/config') body = { config: { enableStock: true, enableExpiry: true, enableSeason: true, alpha: 1, beta: 1, gamma: 1, lambda: 0.1, expiryWindowDays: null, version: 1, scoringVersion: 'v1.2' }, lambdaPolicy: { lambdaMin: 0, lambdaMax: 0.5, version: 1 }, lambdaValid: true };
  else if (url.pathname === '/api/layouts/policy') body = { utilityScoreLabel: 'Weighted utility', utilityScoreDefinition: 'Snapshot score', capacityPolicy: 'UNCONFIGURED_LIMITS_ARE_UNBOUNDED', zones: ['BASELINE','BANNER','BUNDLE','CROSS_SELL','FBT'].map(zone => ({ zone, recommendationType: zone === 'BASELINE' ? null : zone, maxBlocks: 4, maxProducts: 16 })) };
  else if (url.pathname === '/api/campaigns') body = { items: [], page: 0, pageSize: 100, totalElements: 0 };
  else if (url.pathname === '/api/storefront/active-layout') body = { defaultLayout: true, campaign: null, layout: null };
  else if (url.pathname === '/api/mining/snapshots') body = { items: [{ snapshotId: run.snapshotId, status: 'READY', rangeStart: '2026-11-01', rangeEnd: '2026-11-10', asOfDate: '2026-11-10' }], page: 0, pageSize: 100, totalElements: 1 };
  else if (front = storefrontFixture(url.pathname, request.method)) { responseCode = front.status; body = front.body; } else { unexpected.push(url.pathname); responseCode = 500; body = { error: 'Unexpected fixture endpoint' }; }
  return page.call('Fetch.fulfillRequest', { requestId, responseCode, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; !existsSync(portFile) && i < 150; i++) await sleep(100);
  assert.ok(existsSync(portFile), 'Chrome DevTools started');
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  const ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, reject) => { ws.addEventListener('open', done, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  page = new CDP(ws);
  page.on('Fetch.requestPaused', data => fixture(data).catch(error => { if (!closing && !/Invalid InterceptionId/.test(error.message)) errors.push(error.message); }));
  page.on('Runtime.exceptionThrown', data => errors.push(data.exceptionDetails.exception?.description || data.exceptionDetails.text));
  await page.call('Page.enable'); await page.call('Runtime.enable');
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await page.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
  await page.call('Page.navigate', { url: origin + '/login' });
  await until("performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/src/services/authService.ts')", 'session module');
  state.savedEmpty=true;await login('MERCHANDISER',1,42);await has('Generate recommendations to get started.');await has('Generate Recommendations');await click('Generate Recommendations');await until('!!document.querySelector("#f06-generate-form")','modal ready');
  assert.equal(await page.evaluate('document.querySelectorAll("dialog input[type=checkbox]").length'),0);await has('All 4 types included');
  for(const width of [320,390,820,1440]){await page.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});assert.equal(await page.evaluate('(()=>{const d=document.querySelector("dialog");return d.scrollWidth<=d.clientWidth+1&&[...d.querySelectorAll("[data-generation-type]")].every(el=>el.scrollWidth<=el.clientWidth+1);})()'),true);}
  state.mode='tooMany';await page.evaluate('document.querySelector("#f06-generate-form").requestSubmit()');await has('Choose types individually');await click('Choose types individually');await until('document.querySelectorAll("dialog input[type=checkbox]").length===4','individual choices');state.mode='normal';
  await page.evaluate('for(const e of document.querySelectorAll("dialog input[type=checkbox]"))if(e.value!=="BUNDLE")e.click()');await page.evaluate('document.querySelector("#f06-generate-form").requestSubmit()');await until('!document.querySelector("#f06-generate-form")','generated');await until('document.querySelectorAll("[data-recommendation-card]").length===1','saved card loaded');
  await has('Recommendations generated');
  await has('1 created · 1 group with skips (1 check)');
  await has('1 batch needs attention');
  await has('Review and approve recommendations to start designing your layout.');
  assert.equal(await page.evaluate(`(()=>{
    const toast=document.querySelector('[data-f06-generation-toast]');
    const library=document.querySelector('[aria-labelledby=f06-dashboard-title]');
    const bounds=toast.getBoundingClientRect();
    return !library.contains(toast)&&getComputedStyle(toast).position==='fixed'
      &&Math.abs(bounds.top-16)<=1&&document.documentElement.clientWidth-bounds.right<=25
      &&[...toast.querySelectorAll('[role=status] p')].map(p=>p.textContent).join('|')==='Recommendations generated|1 created · 1 group with skips (1 check)';
  })()`),true,'Two-line toast is fixed at the top right outside the Library');
  for(const width of [1440,390,320]){
    await page.call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<768});
    assert.equal(await page.evaluate(`(()=>{
      const alert=document.querySelector('[data-expiry-notice]');
      const tabs=[...document.querySelectorAll('[aria-label="Recommendation types"] [role=tab]')];
      const card=document.querySelector('[data-recommendation-card]');
      const button=card.querySelector('[data-candidate-id]');
      const fits=element=>element.scrollWidth<=element.clientWidth+1;
      return document.documentElement.scrollWidth<=innerWidth+1&&fits(alert)&&tabs.length===4
        &&tabs.every(tab=>fits(tab)&&tab.clientHeight>=42&&tab.clientHeight<=50)
        &&fits(card)&&button.textContent==='View Details';
    })()`),true,'Compact expiry alert, tabs and card at '+width);
    if(width!==320)await capture(width===1440?'recommendations-desktop':'recommendations-mobile','main');
  }
  await page.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await page.evaluate("document.querySelector('[data-expiry-notice]').click()");
  await until("document.querySelector('dialog[open]')?.innerText.includes('Expiry Alerts')",'Compact expiry alert opens its dialog');
  await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await page.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await until("!document.querySelector('dialog[open]')",'Expiry dialog closed');
  assert.equal(await page.evaluate(`(()=>{
    const proposal=document.querySelector('[data-retail-proposal]');
    proposal.scrollIntoView({block:'center'});
    const rect=proposal.getBoundingClientRect();
    const hit=document.elementFromPoint(rect.left+2,rect.top+2);
    return hit?.hasAttribute('data-candidate-id');
  })()`),true,'Clicking the card body targets the same native details button');
  const libraryPosition="document.querySelector('[aria-labelledby=f06-dashboard-title]').getBoundingClientRect().top-document.querySelector('main').getBoundingClientRect().top";
  const libraryTop=await page.evaluate(libraryPosition);
  await page.evaluate("document.querySelector('[aria-label=\"Dismiss generation notification\"]').click()");
  await until("!document.querySelector('[data-f06-generation-toast]')",'Manually dismissed');
  assert.equal(await page.evaluate(libraryPosition),libraryTop,'Dismiss does not shift the Library');
  const countLayout=()=>calls.filter(call=>call.path==='/api/layouts/recommendations').length;
  await until("document.querySelector('#f06-type-BUNDLE span:last-child')?.textContent==='1' && document.querySelector('#f06-type-BANNER span:last-child')?.textContent==='0'",'All tab uses API totals by type');
  const layoutReads=countLayout();
  assert.equal(await page.evaluate("!!document.querySelector('#f06-filter-size')"),false);
  assert.ok(calls.filter(call=>call.path==='/api/recommendations'&&new URLSearchParams(call.query).has('type')).every(call=>['1','20'].includes(new URLSearchParams(call.query).get('pageSize'))));
  for(const type of ['CROSS_SELL','FBT','BANNER','BUNDLE']){
    await page.evaluate(`document.getElementById('f06-type-${type}').click()`);
    await until(`document.getElementById('f06-type-${type}').getAttribute('aria-selected')==='true'
      && document.getElementById('f06-type-panel').getAttribute('aria-busy')==='false'`,'Selected '+type);
    if(type==='BANNER')await has('No banner recommendations found');
    else await until(`!!document.querySelector('[data-recommendation-card][data-type="${type}"]')`,'Cards for '+type);
  }
  assert.equal(countLayout(),layoutReads,'Type changes reuse the run-wide readiness result');
  for(const role of ['MERCHANDISER','STORE_ADMIN']){
    if(role==='STORE_ADMIN')await login(role,1,42);
    await until("document.querySelector('[data-library-view=approved] span')?.textContent==='0'",'Verified zero approved recommendations');
    await page.evaluate("document.querySelector('[data-library-view=approved]').click()");
    await has('No approved recommendations yet.');
    assert.equal(await page.evaluate("!!document.querySelector('#f06-filter-review')"),false);
    await click('Back to All Recommendations');
    await until("!!document.querySelector('[data-candidate-id]:not(:disabled)')",'Details ready for '+role);
    await page.evaluate("document.querySelector('[data-candidate-id]').focus()");
    await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
    await page.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    await until("!!document.querySelector('dialog[open][data-recommendation-detail=\"62\"]')",'Details opened by keyboard');
    await has('Recommended products');
    assert.equal(await page.evaluate("!!document.querySelector('dialog[open] [aria-label=\"Decision actions\"]')"),role==='MERCHANDISER');
    await page.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await page.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await until("!document.querySelector('dialog[open]')&&document.activeElement?.dataset.candidateId==='62'",'Close restores View Details focus');
    state.holdDetail=true;
    await page.evaluate("window.detailsOpener=document.querySelector('[data-candidate-id]');window.detailsOpener.click()");
    await until("document.querySelector('dialog[open]')?.innerText.includes('Loading recommendation details')",'Details remains loading');
    await page.evaluate("document.querySelector('dialog[open] [aria-label=\"Close recommendation details\"]').click()");
    await until("!document.querySelector('dialog[open]')&&document.activeElement===window.detailsOpener",'Close button restores the exact opener even while Details is loading');
    state.holdDetail=false;
  }
  state.approved=true;
  await click('Refresh');await has('1 approved recommendation ready for layout design.');
  await until("!!document.querySelector('[data-recommendation-card] [data-layout-ready]')",'Approved card initially ready');
  await until("document.querySelector('[data-library-view=approved] span')?.textContent==='1'",'Verified approved count');
  await page.evaluate("document.querySelector('[data-library-view=approved]').click()");
  await until("!!document.querySelector('[data-recommendation-card] [data-layout-ready]')",'Approved tab shows a ranked Ready card');
  await until("document.querySelector('#f06-type-BUNDLE span:last-child')?.textContent==='1' && document.querySelector('#f06-type-BANNER span:last-child')?.textContent==='0'",'Approved tab uses API totals by type');
  assert.equal(await page.evaluate("!!document.querySelector('#f06-filter-review')"),false);
  state.changeEligibilityOnDetail=true;
  await page.evaluate("document.querySelector('[data-candidate-id]').click()");
  await until("document.querySelector('dialog[open] [data-status=APPROVED]')!==null",'Fresh Details retains Approved');
  await has('Approved recommendations are not currently ready for layout design. Check product availability.');
  await until("!!document.querySelector('[data-recommendation-card] [data-status=INELIGIBLE]') && !document.querySelector('[data-recommendation-card] [data-layout-ready]')",'Unavailable card loses layout readiness');
  assert.equal(await page.evaluate("!!document.querySelector('[data-recommendation-card] [data-status=APPROVED]')"),true);
  assert.equal(await page.evaluate("[...document.querySelectorAll('button')].some(el=>el.textContent==='Generate More')"),false);
  state.savedEmpty=true;state.mode='empty';
  await login('MERCHANDISER',1,42);await has('Generate Recommendations');await click('Generate Recommendations');
  await until('!!document.querySelector("#f06-generate-form")','Generation modal ready again');
  await page.evaluate('document.querySelector("#f06-generate-form").requestSubmit()');
  await has('0 created · 0 groups with skips (0 checks)');
  const shown=Date.now();
  await until("!document.querySelector('[data-f06-generation-toast]')",'Toast automatically dismissed');
  assert.ok(Date.now()-shown>=4500&&Date.now()-shown<6500,'Toast remains visible for about five seconds');
  await has('No recommendations were generated for this analysis.');
  await has('No Recommendations Found');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);console.log(JSON.stringify({result:'PASS (fixtures)',limitRecovery:true,fixedToast:true,dismissal:true,focusRestoredForBothRoles:true,widths:[320,390,820,1440],artifacts}));
} catch (error) {
  try { if (page) await capture('failure'); } catch {}
  const context=page?await page.evaluate('({url:location.pathname+location.search,text:document.body.innerText.slice(-1800)})').catch(()=>null):null;
  console.log(JSON.stringify({ result: 'FAIL', error: error.stack, checks, unexpected, errors, context,recentReads:calls.slice(-12).map(({path,query,method})=>({path,query,method})),artifacts }, null, 2));
  process.exitCode = 1;
} finally {
  closing = true; state.holdWrite = false; state.holdHistory = false;
  if (page) { try { await page.call('Browser.close'); } catch {} page.ws.close(); }
  if (chrome.exitCode === null) await Promise.race([new Promise(done => chrome.once('exit', done)), sleep(2000)]);
  if (chrome.exitCode === null) chrome.kill();
  const target = resolve(profile);
  if (dirname(target) === base && basename(target).startsWith('paspm-f06-browser-')) {
    try { rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
  }
}
