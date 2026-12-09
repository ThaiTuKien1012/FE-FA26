import assert from './f06.assert';
import { test, type TestContext } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { authService, type AuthUser } from '../src/services/authService';
import { f06Api, F06ApiError } from '../src/features/f06/f06.api';
import { f05Api } from '../src/features/f05/f05.api';
import { RecommendationBrowser } from '../src/features/f06/f06.browse';
import { F06ReviewActions } from '../src/features/f06/components/F06ReviewForm';
import type { RecListParams, RecView } from '../src/features/f06/f06.types';
import { recommendation, eligibility } from './f06.fixtures';
import { user,runFixture,requestFixture } from './f05.fixtures';

const reason = 'Reviewed historical evidence and current availability.';
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function setup(t: TestContext, role: AuthUser['role'] = 'Merchandiser') {
  let actor: AuthUser | null = { ...user, role, storeId: 1 }; let epoch = 'review-test'; let changed = () => {};
  t.mock.method(authService, 'getCurrentUser', () => actor); t.mock.method(authService, 'getSessionId', () => epoch);
  t.mock.method(authService, 'getToken', () => actor ? 'fixture-token' : null);
  t.mock.method(authService, 'subscribe', (callback: () => void) => { changed = callback; return () => {}; });
  t.mock.method(authService, 'request', async () => Response.json({}));
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Live HTTP is not allowed'); });
  t.mock.method(f05Api,'getRun',async()=>runFixture('COMPLETED'));t.mock.method(f05Api,'getRequest',async()=>requestFixture());
  t.mock.method(f05Api,'listRequests',async()=>({items:[],page:0,pageSize:20,totalElements:0}));
  const list = t.mock.method(f06Api, 'list', async (params: RecListParams = {}) => ({ items: [recommendation({ rank: params.miningRunId ? 21 : null })], page: params.page ?? 0, pageSize: params.pageSize ?? 20, totalElements: 45, ordering: params.miningRunId ? 'RANKED_WITHIN_SOURCE_RUN' as const : 'CREATED_DESC' as const }));
  const get = t.mock.method(f06Api, 'get', async () => recommendation());
  const decision = (status: 'APPROVED' | 'REJECTED') => recommendation({ version: 2, reviewStatus: status, reviewedBy: 7, reviewedAt: '2026-11-10T00:00:00Z', reviewReason: reason,
    reviewHistory: [{ oldStatus: 'PENDING_REVIEW', newStatus: status, reviewedBy: 7, reviewedAt: '2026-11-10T00:00:00Z', reason, resultingVersion: 2, eligibilityCheck: eligibility() }] });
  const approve = t.mock.method(f06Api, 'approve', async () => decision('APPROVED'));
  const reject = t.mock.method(f06Api, 'reject', async () => decision('REJECTED'));
  const workflow = new RecommendationBrowser(); t.after(workflow.stop);
  return { workflow, list, get, approve, reject, decision, change: (next: AuthUser | null, session = epoch) => { actor = next; epoch = session; changed(); } };
}
async function open(workflow: RecommendationBrowser) { workflow.start(); await flush(); await workflow.openDetail(62); }

test('one-click approval sends the displayed version once and keeps Details open', async t => {
  const f = setup(t); await open(f.workflow);
  await f.workflow.review(62,'approve');
  assert.equal(f.approve.mock.callCount(), 1); assert.deepEqual(f.approve.mock.calls[0].arguments[1], { expectedVersion: 1 });
  assert.deepEqual(f.workflow.getSnapshot().detail, f.decision('APPROVED'));
  assert.equal(f.workflow.getSnapshot().detailId, 62); assert.equal(f.workflow.getSnapshot().detail!.reviewHistory.length, 1);
});
for (const status of ['INELIGIBLE', 'NEEDS_RECHECK'] as const) test(`${status} blocks approval but permits direct rejection`, async t => {
  const f = setup(t); f.get.mock.mockImplementation(async () => recommendation({ currentEligibility: eligibility(status) })); await open(f.workflow);
  await f.workflow.review(62,'approve'); assert.equal(f.approve.mock.callCount(), 0);
  await f.workflow.review(62,'reject'); assert.equal(f.reject.mock.callCount(), 1);
});
for (const status of ['APPROVED', 'REJECTED'] as const) test(`${status} is final; no review form or second decision`, async t => {
  const f = setup(t); f.get.mock.mockImplementation(async () => recommendation({ reviewStatus: status })); await open(f.workflow);
  await f.workflow.review(62,'approve'); await f.workflow.review(62,'reject');
  assert.equal(f.approve.mock.callCount() + f.reject.mock.callCount(), 0);
  assert.equal(renderToStaticMarkup(createElement(F06ReviewActions, { state: f.workflow.getSnapshot(), workflow: f.workflow })), '');
});
test('review requires only version and never a reason', async t => {
 const f=setup(t);await open(f.workflow);await f.workflow.review(62,'approve');assert.deepEqual(f.approve.mock.calls[0].arguments[1],{expectedVersion:1});
});
test('double click is fenced synchronously and pending review cannot close or refresh', async t => {
  const f = setup(t); await open(f.workflow); const wait = deferred<RecView>(); f.approve.mock.mockImplementation(() => wait.promise);
  const first = f.workflow.review(62,'approve'); const second = f.workflow.review(62,'approve');
  f.workflow.closeDetail(); await f.workflow.openDetail(63); await f.workflow.refresh();
  assert.equal(f.workflow.getSnapshot().detailId, 62); assert.equal(f.get.mock.callCount(), 1); assert.equal(f.approve.mock.callCount(), 1);
  wait.resolve(f.decision('APPROVED')); await Promise.all([first, second]);
});
test('successful review refetches server ranking without replacing it with null detail rank or losing filters/page', async t => {
  const f = setup(t); await open(f.workflow);
  await f.workflow.selectSource(42);
  await f.workflow.applyFilters({ type: 'BUNDLE', reviewStatus: 'PENDING_REVIEW', pageSize: 20 }); await f.workflow.setPage(1); await f.workflow.openDetail(62);
  await f.workflow.review(62,'approve');
  assert.equal(f.workflow.getSnapshot().page, 1); assert.equal(f.workflow.getSnapshot().filters.type, 'BUNDLE');
  assert.equal(f.workflow.getSnapshot().detailId, 62); assert.equal(f.workflow.getSnapshot().detail!.rank, null);
  assert.equal(f.list.mock.calls.at(-1)!.arguments[0]?.page, 1);
});
test('409 reloads changed version/inventory and requires another deliberate click, never retries', async t => {
  const f = setup(t); await open(f.workflow); f.approve.mock.mockImplementation(async () => { throw new F06ApiError(409, 'Inventory changed'); });
  f.get.mock.mockImplementation(async () => recommendation({ version: 2, currentEligibility: eligibility('INELIGIBLE') }));
  await f.workflow.review(62,'approve'); await flush();
  assert.equal(f.approve.mock.callCount(), 1); assert.equal(f.get.mock.callCount(), 2);
  assert.equal(f.workflow.getSnapshot().detail!.version, 2); assert.equal(f.workflow.getSnapshot().reviewAction, null);
  assert.match(f.workflow.getSnapshot().reviewError, /recommendation has changed/);
  await f.workflow.review(62,'approve'); assert.equal(f.workflow.getSnapshot().reviewAction, null);
  await f.workflow.review(62,'reject'); assert.equal((f.reject.mock.calls.at(-1)!.arguments[1] as {expectedVersion:number}).expectedVersion,2);
});
test('another actor resolving a 409 removes actions after GET shows the final decision', async t => {
  const f = setup(t); await open(f.workflow); f.approve.mock.mockImplementation(async () => { throw new F06ApiError(409, 'Version changed'); });
  f.get.mock.mockImplementation(async () => f.decision('REJECTED'));
  await f.workflow.review(62,'approve');
  assert.equal(f.workflow.getSnapshot().detail!.reviewStatus, 'REJECTED'); await f.workflow.review(62,'reject'); assert.equal(f.reject.mock.callCount(), 0);
});
test('lost response is reconciled via GET without claiming failure or replaying a saved decision', async t => {
  const f = setup(t); await open(f.workflow); f.approve.mock.mockImplementation(async () => { throw new F06ApiError(null, 'Response lost'); });
  f.get.mock.mockImplementation(async () => f.decision('APPROVED'));
  await f.workflow.review(62,'approve');
  assert.equal(f.workflow.getSnapshot().detail!.reviewStatus, 'APPROVED'); assert.equal(f.workflow.getSnapshot().reviewError,'');assert.ok(f.workflow.getSnapshot().reviewNotice.includes('Recommendation approved'));
  assert.equal(f.approve.mock.callCount(), 1); assert.equal(f.workflow.getSnapshot().reviewedId,62);
});
test('a failed reconciliation blocks another write until a manual detail read succeeds', async t => {
  const f = setup(t); await open(f.workflow); f.approve.mock.mockImplementation(async () => { throw new F06ApiError(null, 'Offline'); });
  f.get.mock.mockImplementation(async () => { throw new F06ApiError(503, 'Still offline'); });
  await f.workflow.review(62,'approve'); await f.workflow.review(62,'approve');
  assert.equal(f.approve.mock.callCount(), 1); assert.equal(f.workflow.getSnapshot().reviewNeedsRefresh, true);
  f.get.mock.mockImplementation(async () => recommendation()); await f.workflow.openDetail(62); assert.equal(f.workflow.getSnapshot().reviewNeedsRefresh, false);
});
for (const role of ['Store Admin', 'System Admin', 'End-Customer'] as const) test(`${role} cannot approve/reject in the workflow`, async t => {
  const f = setup(t, role); await open(f.workflow); await f.workflow.review(62,'approve');
  assert.equal(f.approve.mock.callCount(), 0); assert.equal(f.reject.mock.callCount(), 0);
});
test('session change/unmount discard late mutation results and abort requests', async t => {
  const f = setup(t); await open(f.workflow); const wait = deferred<RecView>(); f.approve.mock.mockImplementation(() => wait.promise);
  const submit = f.workflow.review(62,'approve'); f.change(null, 'signed-out');
  assert.equal(f.approve.mock.calls[0].arguments[2]?.aborted, true); wait.resolve(f.decision('APPROVED')); await submit;
  assert.equal(f.workflow.getSnapshot().detail, null); assert.equal(f.workflow.getSnapshot().reviewPending, false);
});

async function cards(workflow:RecommendationBrowser) { workflow.start(); await flush(); await workflow.selectSource(42); }

test('card review reads the current version without opening Details and fences double clicks during preflight', async t => {
  const f=setup(t);await cards(f.workflow);const read=deferred<RecView>();f.get.mock.mockImplementation(()=>read.promise);
  const first=f.workflow.review(62,'approve'),second=f.workflow.review(62,'reject');
  assert.equal(f.workflow.getSnapshot().detailId,null);assert.equal(f.workflow.getSnapshot().reviewPending,true);
  assert.deepEqual(f.workflow.getSnapshot().reviewAction,{id:62,action:'approve'});assert.equal(f.workflow.getSnapshot().reviewToast,'');
  assert.equal(f.get.mock.callCount(),1);assert.equal(f.approve.mock.callCount()+f.reject.mock.callCount(),0);
  read.resolve(recommendation({version:8}));await Promise.all([first,second]);
  assert.deepEqual(f.approve.mock.calls[0].arguments[1],{expectedVersion:8});assert.equal(f.reject.mock.callCount(),0);
  assert.equal(f.workflow.getSnapshot().detailId,null);assert.equal(f.workflow.getSnapshot().reviewToast,'Recommendation approved.');
});

test('card preflight rejects changed eligibility without issuing approval',async t=>{
  const f=setup(t);await cards(f.workflow);f.get.mock.mockImplementation(async()=>recommendation({version:3,currentEligibility:eligibility('INELIGIBLE')}));
  await f.workflow.review(62,'approve');assert.equal(f.approve.mock.callCount(),0);assert.equal(f.workflow.getSnapshot().reviewToast,'');assert.match(f.workflow.getSnapshot().reviewError,/changed/);
  await f.workflow.review(62,'reject');assert.deepEqual(f.reject.mock.calls[0].arguments[1],{expectedVersion:3});
});

test('card unknown outcome cannot be replayed by closing Details or filtering; Refresh reconciles with GET',async t=>{
  const f=setup(t);await cards(f.workflow);let offline=false;
  f.get.mock.mockImplementation(async()=>{if(offline)throw new F06ApiError(503,'Offline');return recommendation();});
  f.approve.mock.mockImplementation(async()=>{offline=true;throw new F06ApiError(null,'Response lost');});
  await f.workflow.review(62,'approve');assert.equal(f.workflow.getSnapshot().reviewNeedsRefresh,true);
  f.workflow.closeDetail();await f.workflow.applyFilters({type:'BUNDLE',pageSize:20});await f.workflow.review(62,'approve');
  assert.equal(f.approve.mock.callCount(),1);assert.equal(f.workflow.getSnapshot().reviewNeedsRefresh,true);
  offline=false;await f.workflow.refresh();assert.equal(f.workflow.getSnapshot().reviewNeedsRefresh,false);assert.equal(f.approve.mock.callCount(),1);
});

test('Details shows loading only on the active button and never announces success before the response',async t=>{
  const f=setup(t);await open(f.workflow);const response=deferred<RecView>();f.reject.mock.mockImplementation(()=>response.promise);
  const save=f.workflow.review(62,'reject');const state=f.workflow.getSnapshot();
  const html=renderToStaticMarkup(createElement(F06ReviewActions,{state,workflow:f.workflow}));
  assert.equal((html.match(/disabled=""/g)||[]).length,2);assert.equal((html.match(/Saving\.\.\./g)||[]).length,1);
  assert.doesNotMatch(html,/Confirm|Cancel|textarea/);assert.equal(state.reviewToast,'');
  response.resolve({...f.decision('REJECTED'),reviewReason:null,reviewHistory:[{...f.decision('REJECTED').reviewHistory[0],reason:null}]});await save;
  assert.equal(f.workflow.getSnapshot().detailId,62);assert.equal(f.workflow.getSnapshot().reviewToast,'Recommendation rejected.');
  assert.equal(f.workflow.getSnapshot().detail!.reviewHistory[0].reason,null);
});
