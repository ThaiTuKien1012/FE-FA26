import { Eye } from 'lucide-react';
import { useEffect, useState } from 'react';
import { authService, type AuthUser } from '../../../services/authService';
import { useMiningLocation, type MiningView } from '../f05.navigation';
import { miningButton, miningErrorMessage } from '../f05.display';
import { analysisErrorMessage } from '../f05.presentation';
import type { RequestView, SnapshotView } from '../f05.types';
import { MiningHistoryView } from './MiningHistoryView';
import { SnapshotPicker } from './SnapshotPicker';
import { SystemMiningWorkspace } from './SystemMiningWorkspace';
import { MiningSubmissionPanel, restoreMiningSubmission } from './MiningSubmissionPanel';
import { loadAnalysisSnapshot, requestedAnalysisSnapshot } from '../f05.snapshot-handoff';
const analysisTab=(active:boolean)=>'flex h-10 min-w-0 items-center justify-center rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] '+(active?'bg-[#1E3A2F] text-white':'bg-white text-[#6D7974] hover:bg-[#FAF8F5]');
interface Props { currentUser: AuthUser; initialView?: MiningView; }
function StoreWorkspace({currentUser}:Props) {
  const merchant=currentUser.role==='Merchandiser';
  const {location,navigate}=useMiningLocation(false,merchant?'setup':'history');
  const [selected,setSelected]=useState<SnapshotView|null>(null),[receipt,setReceipt]=useState<RequestView|null>(null);
  const [restored]=useState(()=>merchant?restoreMiningSubmission(currentUser.id):{pending:null,error:''});
  const [locked,setLocked]=useState(Boolean(restored.pending||restored.error)),[revision,setRevision]=useState(0);
  const tab=merchant?location.view:location.view==='setup'?'history':location.view;
  const target=requestedAnalysisSnapshot(window.location.search);
  const [handoff,setHandoff]=useState<{id:number|null;loading:boolean;error:string}>({id:null,loading:false,error:''});
  const [handoffRevision,setHandoffRevision]=useState(0);
  useEffect(()=>{
    if(!merchant||tab!=='setup'||locked||target.id===null)return;
    let live=true;
    setSelected(null);setHandoff({id:target.id,loading:true,error:''});
    void loadAnalysisSnapshot(target.id).then(snapshot=>{if(live){setSelected(snapshot);setHandoff({id:target.id,loading:false,error:''});}}).catch(()=>{
      if(live)setHandoff({id:target.id,loading:false,error:'This snapshot could not be selected. Return to Snapshots to review it, or retry. No other snapshot was selected.'});
    });
    return()=>{live=false;};
  },[merchant,tab,locked,target.id,handoffRevision]);
  const selecting=target.id!==null&&(handoff.id!==target.id||handoff.loading);
  return <div className="mx-auto max-w-6xl space-y-5 text-[#191C1B]">
    <header><h1 className="text-2xl font-semibold sm:text-3xl">Product Analysis</h1><p className="mt-2 text-sm text-[#6D7974]">{merchant?'Discover valuable product combinations to support your merchandising decisions.':'View and monitor previous product analyses.'}</p>{!merchant&&<span className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#EDF0EC] px-2 py-1 text-xs font-medium text-[#6D7974]"><Eye aria-hidden="true" className="h-3.5 w-3.5"/>Read-only access</span>}</header>
    {merchant&&<nav aria-label="Mining workspace" className="grid w-full grid-cols-2 gap-1 rounded-xl border border-[#E7E2D8] bg-white p-1.5 shadow-sm">
      {merchant&&<button type="button" className={analysisTab(tab==='setup')} aria-current={tab==='setup'?'page':undefined} onClick={()=>navigate('setup')}>Run Analysis</button>}
      <button type="button" className={analysisTab(tab==='history')} aria-current={tab==='history'?'page':undefined} onClick={()=>navigate('history')}>Analysis History</button>
    </nav>}
    {receipt&&tab==='history'&&<p role="status" className="rounded-xl bg-[#EDF5F0] p-3 text-sm">Analysis #{receipt.requestId} accepted. Follow its progress below.</p>}
    {tab==='setup'&&merchant&&<>
      {target.error&&<p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{target.error}</p>}
      {!locked&&selecting&&<p role="status" className="text-sm text-[#356B54]">Checking Snapshot #{target.id} for your store...</p>}
      {!locked&&handoff.id===target.id&&handoff.error&&<div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><p>{handoff.error}</p><button className={miningButton+' mt-2'} onClick={()=>setHandoffRevision(x=>x+1)}>Retry Snapshot Selection</button></div>}
      <SnapshotPicker canSubmit canCreateSnapshot locked={locked||selecting} selected={selecting?null:selected} onSelect={setSelected} errorMessage={analysisErrorMessage}/>
    </>}
    {merchant&&<div hidden={tab!=='setup'}><MiningSubmissionPanel user={currentUser} selected={selecting||target.error?null:selected} storeId={currentUser.storeId??null} confirmedStore onLocked={setLocked} onHistory={()=>navigate('history')} onAccepted={request=>{setReceipt(request);setRevision(x=>x+1);navigate('history',null,request.requestId);}}/></div>}
    {tab==='snapshots'&&<SnapshotPicker canSubmit={false} canCreateSnapshot={merchant} locked={false} selected={null} onSelect={()=>{}} errorMessage={miningErrorMessage}/>}
    {tab==='history'&&<MiningHistoryView key={revision} compact={!merchant} requestId={location.requestId} selectionError={location.error} onSelect={id=>navigate('history',null,id)}/>}
  </div>;
}
export function F05WorkspaceView({currentUser,initialView}:Props) {
  const key=JSON.stringify([currentUser.id,currentUser.role,currentUser.storeId,authService.getSessionId()]);
  if(currentUser.role==='System Admin')return <SystemMiningWorkspace key={key} currentUser={currentUser} initialView={initialView??'dashboard'}/>;
  if(currentUser.role!=='Merchandiser'&&currentUser.role!=='Store Admin')return null;
  return <StoreWorkspace key={key} currentUser={currentUser}/>;
}
