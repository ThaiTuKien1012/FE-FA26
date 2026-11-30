import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authService } from '../src/services/authService';
import { f03Api } from '../src/features/f03/f03.api';
import { analysisSnapshotUrl, eligibleAnalysisSnapshot, loadAnalysisSnapshot, requestedAnalysisSnapshot } from '../src/features/f05/f05.snapshot-handoff';
import { snapshot, user } from './f05.fixtures';
import { miningText } from '../src/features/f05/f05.precision';

test('analysis handoff carries only the exact int32 Snapshot ID to Run Analysis', () => {
  assert.equal(analysisSnapshotUrl(936), '/mining?view=setup&snapshotId=936');
  assert.deepEqual(requestedAnalysisSnapshot('?view=setup&snapshotId=936'), { id:936, error:'' });
  assert.deepEqual(requestedAnalysisSnapshot(''), { id:null, error:'' });
  for (const value of ['0','-1','01','1.5','1e2','abc','2147483648','9007199254740993','']) {
    const result=requestedAnalysisSnapshot('?snapshotId='+value);
    assert.equal(result.id,null);assert.ok(result.error);
  }
  assert.throws(()=>analysisSnapshotUrl(2147483648));
});

test('handoff requires a verified READY own-store snapshot and Merchandiser', async t => {
  let actor={...user,role:'Merchandiser' as typeof user.role,storeId:1};
  t.mock.method(authService,'getCurrentUser',()=>actor);
  t.mock.method(authService,'getSessionId',()=> 'fixture-session');
  const exact={...snapshot(),snapshotId:936,totalWeightedUtility:'12345678901.123456'};
  const reads:number[]=[];
  t.mock.method(f03Api,'getSnapshot',async(id:number)=>{reads.push(id);return exact as unknown as Awaited<ReturnType<typeof f03Api.getSnapshot>>;});
  assert.equal(eligibleAnalysisSnapshot(exact),true);
  assert.equal(miningText((await loadAnalysisSnapshot(936)).totalWeightedUtility),'12345678901.123456');
  assert.deepEqual(reads,[936]);
  await assert.rejects(loadAnalysisSnapshot(937),/not available/);
  for(const invalid of [{...exact,storeId:2},{...exact,status:'FAILED'},{...exact,status:'PENDING'},{...exact,totalWeightedUtility:null}]) assert.equal(eligibleAnalysisSnapshot(invalid),false);
  for(const role of ['Store Admin','System Admin','End-Customer'] as const) {
    actor={...actor,role};assert.equal(eligibleAnalysisSnapshot(exact),false);
    await assert.rejects(loadAnalysisSnapshot(936),/Merchandiser/);
  }
  assert.deepEqual(reads,[936,937],'No unauthorized reads or fallback lookup');
});

test('failed, missing, foreign and stale snapshot reads never produce a fallback selection', async t => {
  let session='first';
  t.mock.method(authService,'getCurrentUser',()=>({...user,role:'Merchandiser',storeId:1}));
  t.mock.method(authService,'getSessionId',()=>session);
  const exact={...snapshot(),snapshotId:936};
  t.mock.method(f03Api,'getSnapshot',async()=>{throw new Error('404 or network failure');});
  await assert.rejects(loadAnalysisSnapshot(936),/404 or network/);
  t.mock.method(f03Api,'getSnapshot',async()=>({...exact,storeId:2}));
  await assert.rejects(loadAnalysisSnapshot(936),/not available/);
  t.mock.method(f03Api,'getSnapshot',async()=>{session='second';return exact;});
  await assert.rejects(loadAnalysisSnapshot(936),/session changed/);
});
