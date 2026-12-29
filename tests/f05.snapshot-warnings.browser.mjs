// Run only via: npx.cmd --no-install tsx tests/f05.browser.mjs
// A temporary Chrome profile and CDP intercept ALL /api requests before navigation.
// No real API request is forwarded; fake writes exist only in this test process.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, dirname, basename } from 'node:path';
import { user, payload, configuration, snapshot, requestFixture, runFixture, benchmarkFixture, progressFixture, efimRequestFixture, conversionRequestFixture, conversionRunFixture } from './f05.fixtures.ts';
import { configView as weightConfig } from './f03.fixtures.ts';

const origin=process.env.PASPM_TEST_ORIGIN || 'http://127.0.0.1:3000';
const chrome=process.env.F05_TEST_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base=resolve(tmpdir()), profile=mkdtempSync(join(base,'paspm-f05-sync-test-'));
const processChrome=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-sync','--disable-extensions','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let fixtureRole, cdp, initId, postBodies=[], unexpected=[], browserErrors=[];
const sampleUsers=[
 {userId:1,name:'Administrator Fixture',email:'admin@example.invalid',roleCode:'SYSTEM_ADMIN',status:'ACTIVE',emailVerified:true,storeId:null,avatarUrl:'/api/users/1/avatar'},
 {userId:5,name:'Merchandiser Fixture',email:'merch@example.invalid',roleCode:'MERCHANDISER',status:'INACTIVE',emailVerified:true,storeId:1,avatarUrl:'/api/users/5/avatar'},
 {userId:6,name:'Store Staff',email:'store@example.invalid',roleCode:'STORE_ADMIN',status:'ACTIVE',emailVerified:true,storeId:1,avatarUrl:'/unavailable-avatar.png'},
 {userId:7,name:'Customer Fixture',email:'customer@example.invalid',roleCode:'END_CUSTOMER',status:'PENDING_VERIFICATION',emailVerified:false,storeId:null,avatarUrl:null}
];
let precisionFixture=false, accountKeyboardFixture=false;
const state={noTransactions:false,systemHistoryCount:1,singleStore:false,conversion:'legacy',emptyPatterns:false,failedRun:false,storeHistory:'normal',users:sampleUsers.map(x=>({...x})),usersError:false,userSaveError:false,userRoleError:false,activationBlocked:false,holdAccountWrites:false,missingRuntime:false,snapshotCount:1,snapshotWarnings:[],submitError:null,progressOverride:null,progressError:null,legacySingle:false,policy:{scoringVersion:'W2_EXPIRY_SEASON_V1',lambdaMax:0.5,version:1},config:{version:0,algorithm:'EFIM',minUtilMode:null,minUtilValue:null,changedBy:null,changedAt:null},conflict:false,hasRequest:false,failPost:true,compare:true,requestReads:0,mismatchStore2:false,slowHistory:false,holdConfig:false,calls:[]};
class CDP {
  pending=new Map();id=0;listeners=new Map();
  constructor(ws){this.ws=ws;ws.addEventListener('message',event=>{
    const data=JSON.parse(event.data);
    if(data.id){const p=this.pending.get(data.id);if(!p)return;this.pending.delete(data.id);data.error?p.reject(new Error(data.error.message)):p.resolve(data.result);}
    else for(const callback of this.listeners.get(data.method)||[])void callback(data.params);
  });}
  call(method,params={}){return new Promise((resolve,reject)=>{
    const id=++this.id;const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('CDP timeout: '+method));},method==='Page.captureScreenshot'?30000:10000);
    this.pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
    this.ws.send(JSON.stringify({id,method,params}));
  });}
  on(name,callback){this.listeners.set(name,[...(this.listeners.get(name)||[]),callback]);}
}
async function evaluate(expression){
  const result=await cdp.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw new Error(result.exceptionDetails.text+': '+result.exceptionDetails.exception?.description);
  return result.result?.value;
}
async function until(expression,label,timeout=10000){
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await evaluate(expression))return;await sleep(80);}
  throw new Error('UI timeout: '+label);
}
const visibleText="([...document.querySelectorAll('main,header,section,[role=alert],[role=status]')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden').map(e=>e.innerText).join(' ').replace(/\\s+/g,' '))";
async function textIncludes(text){await until(visibleText+'.toLowerCase().includes('+JSON.stringify(text.toLowerCase())+')',text);}
async function click(text){
  await until("[...document.querySelectorAll('button')].some(b=>b.getClientRects().length&&!b.disabled&&b.innerText.replace(/\\s+/g,' ').trim()==="+JSON.stringify(text)+")",'Clickable button '+text);
  const ok=await evaluate("(()=>{const b=[...document.querySelectorAll('button')].sort((a,b)=>Number(Boolean(b.closest('main')))-Number(Boolean(a.closest('main')))).find(b=>b.getClientRects().length&&b.innerText.replace(/\\s+/g,' ').trim()==="+JSON.stringify(text)+");if(!b||b.disabled)return false;b.click();return true;})()");
  assert.equal(ok,true,'Clickable button: '+text);
}
async function openConfirmation(){await until("[...document.querySelectorAll('main button[type=submit]')].some(e=>e.getClientRects().length&&!e.disabled)",'Mining submit enabled');await evaluate("[...document.querySelectorAll('main button[type=submit]')].find(e=>e.getClientRects().length&&!e.disabled).click()");await until("document.querySelector('dialog[open]')?.innerText.includes('Confirm Analysis')",'Single short confirmation');assert.equal(await evaluate("!!document.querySelector('input[type=checkbox]')"),false);}
async function submitMining(){await openConfirmation();await evaluate("(()=>{const b=[...document.querySelectorAll('dialog[open] button')].find(e=>e.innerText==='Confirm Run');b.click();b.click();})()");}
async function noSystemDetailsDebug(){await until('document.querySelectorAll("dialog [data-result-card]").length===2','System result cards loaded');assert.equal(await evaluate('(()=>{const d=document.querySelector("dialog[open]");return d.querySelectorAll("details,summary,[data-execution-run]").length===0&&!/Execution Details|Technical Details|Request key|Snapshot hash|Input hash|SPMF|Java Heap|library version|conversion metadata|STORED_LEGACY_V0/i.test(d.textContent);})()'),true,'System summary never exposes diagnostic information');}

async function noStoreDebug(){assert.equal(await evaluate("/Technical Details|Additional details|Request key|Snapshot hash|Input hash|SPMF|WHOLE_UNIT_HALF_UP|LOSSLESS|NOT_REQUESTED|outputBytes|Java Heap|STORED_LEGACY_V0|009f3ef1-d4ba-4291-9854-b74c6878d26b/i.test(document.querySelector('main').textContent)"),false,'Store views contain no technical dumps, even collapsed');}
async function input(label,value){
  assert.equal(await evaluate("(()=>{const e=document.querySelector('input[aria-label="+JSON.stringify(label)+"]');if(!e||e.disabled)return false;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,"+JSON.stringify(value)+");e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()"),true,'Input '+label);
}
let sessionRevision=0;
async function session(role,url='/mining',legacy=false){
  fixtureRole=role;
  const marker='f05-session-'+(++sessionRevision);
  if(initId)await cdp.call('Page.removeScriptToEvaluateOnNewDocument',{identifier:initId});
  const code="window.f05SessionMarker="+JSON.stringify(marker)+";localStorage.clear();sessionStorage.clear();document.cookie='PASPM-CSRF="+(role?'fixture-csrf; path=/':'; Max-Age=0; path=/')+"';"+
    (legacy?"sessionStorage.setItem('paspm:f05:pending:"+encodeURIComponent(user.id)+"',"+JSON.stringify(JSON.stringify({requestKey:payload.requestKey,snapshotId:2,algorithms:['EFIM'],minUtilValue:30}))+ ");":"");
  initId=(await cdp.call('Page.addScriptToEvaluateOnNewDocument',{source:code})).identifier;
  await cdp.call('Page.navigate',{url:origin+url});
  await until("window.f05SessionMarker==="+JSON.stringify(marker)+"&&document.readyState!=='loading'&&document.getElementById('root')?.childElementCount>0",'New session document rendered',20000);
}
function responsePage(items,query){const page=Number(query.get('page')||0),pageSize=Number(query.get('pageSize')||20);return {items:items.slice(page*pageSize,(page+1)*pageSize),page,pageSize,totalElements:items.length};}
async function paused({requestId,request}){
  const url=new URL(request.url),path=url.pathname,method=request.method;
  state.calls.push({method,path,search:url.search,body:request.postData??null});
  let body,code=200;
  try {
    assert.equal(fixtureRole==='System Admin'&&path.startsWith('/api/mining/'),false,'System Admin must use System-scoped mining endpoints');
    assert.equal(method==='POST'&&path==='/api/system/mining/requests',false,'Temporary Frontend policy forbids System manual analysis');
    assert.equal(fixtureRole==='System Admin'&&/\/(patterns|benchmark)$/.test(path),false,'System monitoring must never read raw patterns or benchmarks');
    assert.equal(fixtureRole==='Merchandiser'&&path==='/api/system/mining/config',false,'Merchandiser must not read System policy');
    if (request.method === 'GET' && url.pathname === '/api/notifications/unread-count') body = { unreadCount: 0 };
    else if (path === '/api/auth/refresh') {
      body = { accessToken: 'browser-test-only-token', expiresIn: 3600, tokenType: 'Bearer', csrfToken: 'fixture-csrf' };
    } else if (path === '/api/auth/logout') {
      body = { message: 'Logged out' };
    } else if (path === '/api/auth/me') {
      body = { userId: fixtureRole === 'System Admin' ? 1 : 12, name: 'Fixture User', email: 'fixture@example.invalid', roleCode: ({ 'System Admin': 'SYSTEM_ADMIN', 'Store Admin': 'STORE_ADMIN', Merchandiser: 'MERCHANDISER', 'End-Customer': 'END_CUSTOMER' })[fixtureRole], storeId: fixtureRole === 'System Admin' ? null : 1, status: 'ACTIVE', emailVerified: true };
    } else if(path==='/api/users'){
      if(method==='POST'){while(state.holdAccountWrites)await sleep(20);const sent=JSON.parse(request.postData);assert.deepEqual(Object.keys(sent).sort(),['email','name','roleCode','storeId']);const created={...sent,userId:8,status:'PENDING_VERIFICATION',emailVerified:false};state.users.push(created);body=created;code=201;}
      else if(state.usersError){code=503;body={error:'Accounts unavailable'};}else body=state.users;
    }
    else if(/^\/api\/users\/\d+(\/role|\/status)?$/.test(path)){
      if(method!=='GET')while(state.holdAccountWrites)await sleep(20);
      if(method!=='GET'&&(state.userSaveError||(state.userRoleError&&path.endsWith('/role')))){code=500;body={error:'Test account update failed'};}
      else if(method==='PATCH'&&path.endsWith('/status')&&state.activationBlocked&&JSON.parse(request.postData).status==='ACTIVE'){code=400;body={error:'Account must complete OTP activation first'};}
      else {body=state.users.find(x=>x.userId===Number(path.split('/')[3]));if(method!=='GET')Object.assign(body,JSON.parse(request.postData));}

    }
    else if(path==='/api/roles')body=[{code:'SYSTEM_ADMIN',display_name:'System Admin'},{code:'STORE_ADMIN',display_name:'Store Admin'},{code:'MERCHANDISER',display_name:'Merchandiser'},{code:'END_CUSTOMER',display_name:'End-Customer'}];
    else if(path==='/api/system/utility/lambda-policy'){
      if(method==='PUT'){const sent=JSON.parse(request.postData);assert.deepEqual(Object.keys(sent).sort(),['lambdaMax']);state.policy={...state.policy,...sent,version:state.policy.version+1};}body=state.policy;
    }
    else if(path==='/api/utility/config')body={...structuredClone(weightConfig),lambdaPolicy:state.policy};
    else if(path==='/api/system/stores')body=responsePage(state.singleStore?[{storeId:1,name:'Store A'}]:[{storeId:1,name:accountKeyboardFixture?'Alpha Store':'Store A'},{storeId:2,name:accountKeyboardFixture?'Beta Store':'Store B'}],url.searchParams);
    else if(path==='/api/system/mining/config'){
      if(method==='PUT'){
        const sent=JSON.parse(request.postData);
        if(state.conflict){state.conflict=false;code=409;body={error:'Mining configuration version conflict'};}
        else {assert.equal(sent.expectedVersion,state.config.version);state.config={...configuration,...sent,version:state.config.version+1};delete state.config.expectedVersion;body=state.config;}
        await sleep(120);
      }else {while(state.holdConfig)await sleep(20);body=state.config;}
    }else if((path==='/api/system/mining/requests'||path==='/api/mining/requests')&&method==='POST'){
      const sent=JSON.parse(request.postData);postBodies.push(request.postData);
      assert.deepEqual(Object.keys(sent).sort(),path.startsWith('/api/system/')?['requestKey','snapshotId','storeId']:['requestKey','snapshotId']);if(path==='/api/mining/requests')assert.equal(fixtureRole,'Merchandiser');
      state.compare=false;state.hasRequest=true;state.requestReads=0;
      if(state.submitError){code=state.submitError.code;body={error:state.submitError.message};}else {
      if(state.failPost){state.failPost=false;await cdp.call('Fetch.failRequest',{requestId,errorReason:'ConnectionReset'});return;}
      code=202;body={...efimRequestFixture(),snapshotId:sent.snapshotId,requestKey:sent.requestKey};}
    }else {
      const storeId=Number(path.match(/\/stores\/(\d+)\//)?.[1]||1);
      if(path.endsWith('/snapshots'))body=responsePage(storeId===1?Array.from({length:state.snapshotCount},(_,i)=>({...snapshot(),warnings:state.snapshotWarnings,snapshotId:i+2,totalWeightedUtility:898000})):[],url.searchParams);
      else if(/\/requests$/.test(path)){
        if(path==='/api/mining/requests')while(state.storeHistory==='hold')await sleep(20);
        if(state.slowHistory&&storeId===1)await sleep(500);
        body=responsePage((storeId===1||state.mismatchStore2)&&state.hasRequest?(fixtureRole==='System Admin'?Array.from({length:state.systemHistoryCount},(_,index)=>({...requestFixture('COMPLETED'),requestId:17+state.systemHistoryCount-1-index})):[requestFixture('COMPLETED')]):[],url.searchParams);
        if(path==='/api/mining/requests'&&state.storeHistory==='empty')body=responsePage([],url.searchParams);
        if(path==='/api/mining/requests'&&state.storeHistory==='error'){code=503;body={error:'Fixture analysis history unavailable'};}
      }else if(/\/requests\/17\/progress$/.test(path)){
        state.requestReads++;
        const status=state.requestReads<2?'PENDING':state.requestReads<3?'RUNNING':'COMPLETED';
        body=state.progressOverride??progressFixture(status,storeId);
        if(state.compare)body={...body,totalSteps:5,completedSteps:status==='COMPLETED'?5:0,percent:status==='COMPLETED'?100:0,algorithm:status==='PENDING'?null:'HUI_MINER',comparisonStatus:status==='COMPLETED'?'MATCH':'PENDING'};
        if(state.progressError){code=state.progressError;body={error:'Fixture progress unavailable'};}
      }else if(/\/requests\/17$/.test(path)){
        body={...requestFixture(state.requestReads<2?'PENDING':state.requestReads<3?'RUNNING':'COMPLETED'),snapshot:{...snapshot(),warnings:state.snapshotWarnings},algorithms:state.compare?['HUI_MINER','EFIM']:[state.legacySingle?'HUI_MINER':'EFIM'],comparisonStatus:state.compare?(state.requestReads<3?'PENDING':'MATCH'):'NOT_REQUESTED'};
      }else if(path.endsWith('/requests/17/runs')){
        const status=state.requestReads<3?'RUNNING':'COMPLETED';
        body=state.compare?[runFixture(status),{...runFixture(status),runId:43,algorithm:'EFIM'}]:[{...runFixture(status),algorithm:state.legacySingle?'HUI_MINER':'EFIM',runtimeMillis:status!=='COMPLETED'||state.missingRuntime?null:242,memoryMiB:status==='COMPLETED'?11.135678:null,patternCount:status==='COMPLETED'?25:null}];
      }
      else if(path.endsWith('/runs/42/patterns'))body=responsePage([{patternId:91,runId:42,productIds:[7,2],utility:12.123456,utilitySpmf:12,patternSize:2,supportCount:null}],url.searchParams);
      else if(path.endsWith('/runs/42'))body={...runFixture('COMPLETED'),algorithm:state.compare||state.legacySingle?'HUI_MINER':'EFIM'};
      else if(/^\/api\/products\/\d+$/.test(path)){const id=Number(path.split('/').at(-1));if(id===999){code=404;body={error:'Product unavailable'};}else body={id,name:id===7?'Green Tea':'Product '+id};}
      else if(path==='/api/transactions')body={content:state.noTransactions?[]:[{transactionId:1}],page:0,pageSize:1,totalElements:state.noTransactions?0:5};
      else {unexpected.push({method,path});code=500;body={error:'Unexpected test API route'};}
    }
    if (code < 300 && state.conversion !== 'legacy') {
      const decorate = row => {
        if (!row || typeof row !== 'object' || typeof row.conversionVersion !== 'string') return row;
        const metadata = state.conversion === 'unknown' ? { conversionMode:null,roundingUnit:null,conversionVersion:'STORED_LEGACY_V0' } : (() => {
          const expected = row.runId ? conversionRunFixture(state.conversion, row.status, row.storeId) : conversionRequestFixture(state.conversion, row.status, row.storeId);
          return Object.fromEntries(['conversionMode','roundingUnit','conversionVersion','minUtilSpmf',...(row.runId?[]:['effectiveMinUtility','utilityScale','divisor','totalScaledUtility'])].map(key=>[key,expected[key]]));
        })();
        return {...row,...metadata,...(row.runId && state.emptyPatterns && row.status==='COMPLETED'?{patternCount:0}:{}),...(state.failedRun?row.runId?{status:'TIMED_OUT',failureCode:'TIMED_OUT',failureMessage:'Execution time limit exceeded',patternCount:null}:{status:'FAILED'}:{})};
      };
      body=Array.isArray(body)?body.map(decorate):body?.items?{...body,items:body.items.map(decorate)}:decorate(body);
      if(path.endsWith('/runs/42/patterns')) body=state.emptyPatterns?responsePage([],url.searchParams):responsePage([{patternId:91,runId:42,productIds:[7,2],utility:state.conversion==='WHOLE_UNIT_HALF_UP'?12:12.123456,utilitySpmf:state.conversion==='WHOLE_UNIT_HALF_UP'?12:12123456,patternSize:2,supportCount:null}],url.searchParams);
    }
    await cdp.call('Fetch.fulfillRequest',{requestId,responseCode:code,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(precisionFixture ? JSON.stringify(body).replace(/("utility":)[-\d.eE+]+/g,'$1'+'12345678901.123456').replace(/("totalWeightedUtility":)[-\d.eE+]+/g,'$1'+'12345678901.123456').replace(/("totalScaledUtility":)[-\d.eE+]+/g,'$1'+'9223372036854775807').replace(/("divisor":)[-\d.eE+]+/g,'$1'+'9007199254740993').replace(/("runtimeMillis":)[-\d.eE+]+/g,'$1'+'9007199254740993') : JSON.stringify(body)).toString('base64')});
  }catch(e){
    // Cancelled reads during navigation can no longer be fulfilled.
    if(!/Invalid InterceptionId|Invalid Fetch|No resource|Session closed|Target closed/.test(e.message))browserErrors.push(e.message);
    try{await cdp.call('Fetch.failRequest',{requestId,errorReason:'Aborted'});}catch{}
  }
}
const artifactDirectory=process.env.PASPM_TEST_NO_ARTIFACTS === '1' ? null : mkdtempSync(join(base,'paspm-f05-redesign-preview-'));
async function capture(name){assert.equal(await evaluate("/remaining runs|next available run|runs per week|runs per month/i.test(document.querySelector('main')?.innerText||'')"),false,'No invented quota UI');if (!artifactDirectory) return;await sleep(100);const shot=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:!(/^(add-account|edit-)/.test(name))});writeFileSync(join(artifactDirectory,name+'.png'),Buffer.from(shot.data,'base64'));}
async function select(label,value){assert.equal(await evaluate("(()=>{const e=document.querySelector('select[aria-label="+JSON.stringify(label)+"]');if(!e||e.disabled)return false;e.value="+JSON.stringify(value)+";e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()"),true,'Select '+label);}
const checks=[];
try{
  await untilFile();
  const port=Number(readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  cdp=new CDP(ws);cdp.on('Fetch.requestPaused',paused);cdp.on('Runtime.exceptionThrown',x=>browserErrors.push(x.exceptionDetails.exception?.description||x.exceptionDetails.text));
  await cdp.call('Page.enable');await cdp.call('Runtime.enable');
  await cdp.call('Fetch.enable',{patterns:[{urlPattern:'*://*/api/*',requestStage:'Request'}]});
  await cdp.call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});



  state.hasRequest=true;state.compare=false;state.requestReads=100;
  state.snapshotWarnings=['Product 7: MISSING_PUSH_DAY','Product 7: MISSING_PUSH_DAY','Product 999: PUSH_DAY_REACHED','Unmatched historical evidence'];
  const saved=JSON.stringify(state.snapshotWarnings);
  for(const role of ['Merchandiser','Store Admin']){
    await session(role,'/mining?view=history&requestId=17');await textIncludes('Analysis Overview');await textIncludes('Snapshot Warnings');
    assert.equal(await evaluate('document.querySelector("[data-snapshot-warnings]").open'),false,'Starts collapsed');
    assert.equal(await evaluate('document.querySelector("[data-snapshot-warnings] summary").textContent.includes("4 warnings")'),true);
    await evaluate('document.querySelector("[data-snapshot-warnings] summary").click()');
    await textIncludes('Green Tea (Product #7):');await textIncludes('Product 999:');await textIncludes('Repeated 2 times');await textIncludes('Some batches have no Push Day');await textIncludes('The batch has reached its Push Day.');await textIncludes('Unmatched historical evidence');
    assert.equal(await evaluate('document.querySelectorAll("[data-snapshot-warnings] ol > li").length'),3,'Exact duplicates are grouped');
    assert.equal(await evaluate('document.querySelector("[data-snapshot-warnings]").innerText.includes("MISSING_PUSH_DAY")'),false,'Same explanation as F03');
    assert.equal(JSON.stringify(state.snapshotWarnings),saved,'Snapshot data unchanged');
    assert.equal(await evaluate(`!!document.querySelector('[aria-label="Analysis Progress"]')`),true);
    await textIncludes('View Recommendations');
    for(const width of [1440,390,320]){
      await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});await sleep(100);
      assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);
      const style=await evaluate('(()=>{const panel=document.querySelector("[data-snapshot-warnings]"),summary=panel.querySelector("summary"),s=getComputedStyle(panel),h=getComputedStyle(summary);return{border:s.borderTopColor,radius:s.borderRadius,bg:s.backgroundColor,padding:h.padding,font:h.fontWeight}})()');
      assert.equal(style.border,'oklch(0.924 0.12 95.746)');assert.equal(style.radius,'12px');assert.equal(style.padding,'12px 16px');assert.equal(style.font,'600');
      await capture('snapshot-warnings-'+role+'-'+width);
    }
    await evaluate('document.querySelector("[data-snapshot-warnings] summary").click()');assert.equal(await evaluate('document.querySelector("[data-snapshot-warnings]").open'),false);
    checks.push(role+': shared F03 styling, collapse, names/IDs, missing-product fallback, duplicate counts and saved explanations');
  }
  assert.equal(postBodies.length,0);assert.deepEqual(browserErrors,[]);assert.deepEqual(unexpected,[]);
  console.log(JSON.stringify({result:'PASS (HTTP fixtures)',checks,realBackendWrites:0,artifactDirectory}));
}catch(e){
  try{await capture('failure');}catch{}
  console.log(JSON.stringify({result:'FAIL',error:e.stack,browserErrors,unexpected,checks,diagnostics:await evaluate("({url:location.href,ready:document.readyState,root:document.getElementById('root')?.innerText.slice(0,300)})").catch(()=>null),artifactDirectory},null,2));
  process.exitCode=1;
}finally{
  state.storeHistory='normal';
  if(cdp){try{await cdp.call('Browser.close');}catch{}cdp.ws.close();}
  if(processChrome.exitCode===null){await Promise.race([new Promise(r=>processChrome.once('exit',r)),sleep(3000)]);}
  if(processChrome.exitCode===null)processChrome.kill();
  const target=resolve(profile);
  if(dirname(target)===base&&basename(target).startsWith('paspm-f05-sync-test-')){
    try{rmSync(target,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{console.log('Temporary test profile could not be fully removed: '+target);}
  }
}
async function expectRoute(path,label){
  await until('location.pathname==='+JSON.stringify(path),'route '+path);
  await until("document.querySelector('nav[aria-label=\"Main Navigation\"] button[aria-current=page]')?.innerText==="+JSON.stringify(label),'active '+label);
}
async function untilFile(){
  const end=Date.now()+10000;
  while(Date.now()<end){if(existsSync(join(profile,'DevToolsActivePort')))return;await sleep(100);}
  throw new Error('Chrome did not start; run with an approved native browser environment.');
}
