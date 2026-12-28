import {useEffect,useLayoutEffect,useRef} from 'react';
import { merchandiserMessage } from '../../../utils/merchandiserCopy';
import { CircleCheck, Layers, Loader2, PackageSearch, RefreshCw, ListFilter, ChevronDown } from 'lucide-react';
import { miningButton, miningPrimaryButton } from '../../f05/f05.display';
import type { RecommendationBrowser, RecommendationBrowseState } from '../f06.browse';
import { REVIEW_STATUSES } from '../f06.validation';
import { recommendationTypeCopy } from '../f06.presentation';
import { F06Pages } from './F06Pages';
import { F06RankedSource } from './F06RankedSource';
import { F06RecommendationTable } from './F06RecommendationTable';
import { F06RecommendationDetails } from './F06RecommendationDetails';
import { F06ReviewToast } from './F06ReviewToast';
import { F06RunSummary } from './F06RunSummary';
import { F06TypeTabs } from './F06TypeTabs';
import { recommendationLabel, recommendationNumber } from './F06ReadShared';

export function F06DashboardContent({state,workflow,onSelectRun,onChooseAnalysis,onGenerate,generationAttempted=false}:{state:RecommendationBrowseState;workflow:RecommendationBrowser;onSelectRun?:(id:number)=>void;onChooseAnalysis?:()=>void;onGenerate?:()=>void;generationAttempted?:boolean}) {
  const panel=useRef<HTMLDivElement>(null);
  const detailTrigger=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{
    if(state.detailId!==null||!detailTrigger.current)return;
    const trigger=detailTrigger.current;
    detailTrigger.current=null;
    const candidate=trigger.isConnected?trigger:panel.current?.querySelector<HTMLButtonElement>(`button[data-candidate-id="${trigger.dataset.candidateId}"]`);
    (candidate&&!candidate.disabled?candidate:document.getElementById('f06-library-tab'))?.focus({preventScroll:true});
  },[state.detailId]);
  useLayoutEffect(()=>{
    const node=panel.current;
    if(!state.reviewPending||!node)return;
    // Removing the final pending card must not collapse the page while its replacement page loads.
    const previous=node.style.minHeight;
    node.style.minHeight=node.getBoundingClientRect().height+'px';
    return()=>{node.style.minHeight=previous;};
  },[state.reviewPending]);
  useEffect(()=>{if(!state.reviewToast)return;const timer=setTimeout(workflow.dismissReviewToast,3000);return()=>clearTimeout(timer);},[state.reviewToast,workflow]);
  const view = state.libraryView ?? 'all';
  const approved = view === 'approved';
  const counts = state.typeCounts?.[view];
  const typeCountTotal = approved ? state.approvedTotal : state.runTotal;
  useEffect(() => {
    if (!counts) void workflow.loadTypeCounts(view);
  }, [workflow, view, counts, typeCountTotal, state.typeCountRevision, state.sourceRun]);
  useEffect(() => { if (state.summaryRevision) void workflow.loadSummary(); }, [workflow, state.sourceRun, state.summaryRevision]);
  const data=state.list,type=state.filters.type??'BUNDLE',copy=recommendationTypeCopy[type];
  if(state.role!=='Merchandiser'&&state.role!=='Store Admin')return <p role="alert">Recommendations are unavailable for this role.</p>;
  if(!state.sourceRun&&!state.sourceLoading)return <section className="space-y-4 rounded-2xl border border-[#E7E2D8] bg-white p-4 sm:p-5"><F06RankedSource state={state} workflow={workflow} generationAttempted={generationAttempted} onSelectRun={onSelectRun} onChooseAnalysis={onChooseAnalysis}/>{state.error&&<p role="alert" className="text-sm text-red-800">{merchandiserMessage(state.error)}</p>}</section>;
  return <div className="space-y-4"><F06RankedSource state={state} workflow={workflow} generationAttempted={generationAttempted} onSelectRun={onSelectRun} onChooseAnalysis={onChooseAnalysis}/><section aria-labelledby="f06-dashboard-title" className="min-w-0 space-y-5 rounded-2xl border border-[#E7E2D8] bg-white p-4 shadow-sm sm:p-6">
    {state.reviewError&&state.detailId===null&&<p role="alert" className="text-sm text-red-800">{state.reviewError}</p>}
    <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 id="f06-dashboard-title" className="text-xl font-semibold">Recommendation Library</h2></div>{state.runTotal!==null&&<div className="flex flex-wrap gap-2"><button type="button" className={miningButton} disabled={state.loading||state.refreshing||state.reviewPending||state.availabilityLoading} onClick={()=>void workflow.refresh(true)}><RefreshCw aria-hidden="true" className="mr-1.5 inline h-4 w-4"/>Refresh</button></div>}</header>
    {state.sourceRun&&<div role="group" aria-label="Recommendation library views" className="grid grid-cols-2 gap-2 rounded-xl border border-[#DDE5DE] bg-[#F4F7F4] p-1.5">
      {(['all','approved'] as const).map(view => {
        const selected = approved === (view === 'approved');
        const count = view === 'approved' ? state.approvedTotal : state.runTotal === null ? null : state.runTotal - (state.hiddenTotal ?? 0);
        return <button key={view} type="button" data-library-view={view} aria-pressed={selected} disabled={state.reviewPending||state.availabilityLoading}
          className={`flex min-h-12 min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-center text-xs sm:gap-2 sm:px-3 sm:text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[#356B54] ${selected?'bg-[#1E3A2F] text-white':'bg-[#E8EFEB] text-[#1E3A2F] hover:bg-[#DDE8E1]'}`}
          onClick={()=>void workflow.setLibraryView(view)}>
          {view==='approved'?<CircleCheck aria-hidden="true" className="h-4 w-4 shrink-0"/>:<Layers aria-hidden="true" className="h-4 w-4 shrink-0"/>}
          {view==='approved'?'Approved Recommendations':'All Recommendations'}{count!=null&&<span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] leading-tight tabular-nums ${selected?'bg-white/15':'bg-[#D9E7DE]'}`}>{count.toLocaleString('en-US')}</span>}
        </button>;
      })}
    </div>}
    {state.sourceRun&&<F06RunSummary summary={state.summary??null} error={state.summaryError} onGenerate={state.role==='Merchandiser'&&state.runTotal!==0?onGenerate:undefined}/>}
    {state.sourceLoading?<p role="status" className="text-sm text-[#6D7974]">Checking selected analysis...</p>:!state.sourceRun?<>{state.error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{merchandiserMessage(state.error)}</p>}<p className="text-sm text-[#6D7974]">Choose a completed analysis to view its recommendations.</p></>:state.availabilityLoading?<p role="status" className="py-6 text-sm text-[#6D7974]">Checking saved recommendations...</p>:state.runTotal===null?<div className="space-y-3 rounded-xl border border-[#E7E2D8] p-4"><p role="alert" className="text-sm text-red-800">{state.availabilityError||'Saved recommendations have not been checked yet.'}</p><button type="button" className={miningButton} onClick={()=>void workflow.refresh(true)}>Retry Recommendations</button></div>:approved&&state.approvedTotal===0?<><F06TypeTabs counts={counts} value={type} disabled={state.reviewPending} onChange={next=>void workflow.applyFilters({...state.filters,type:next})}/><div className="rounded-xl bg-[#FAF8F5] p-5 text-sm text-[#6D7974]"><p>No approved recommendations yet.</p><button type="button" className={miningButton+' mt-3'} onClick={()=>void workflow.setLibraryView('all')}>Back to All Recommendations</button></div></>:state.runTotal===0?<section data-run-empty aria-labelledby="f06-empty-title" className="rounded-2xl border border-[#DDE8DF] bg-[#F4F8F5] px-5 py-8 text-center sm:px-10"><PackageSearch aria-hidden="true" className="mx-auto h-10 w-10 text-[#356B54]"/><h3 id="f06-empty-title" className="mt-4 text-xl font-semibold text-[#1E3A2F]">{generationAttempted?'No Recommendations Found':state.role==='Merchandiser'?'Ready to Generate Recommendations':'Awaiting Recommendations'}</h3><p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-[#47564D]">{generationAttempted?"No recommendations met your store's rules. Review the generation feedback or choose other recommendation types before trying again.":state.role==='Merchandiser'?'Your analysis is complete. Turn the discovered product combinations into recommendations for your store.':'This analysis is complete and awaiting recommendations from your Merchandiser. You can view them once they are generated.'}</p><div className="mt-5 flex flex-wrap justify-center gap-2">{state.role==='Merchandiser'&&onGenerate&&<button type="button" className={miningPrimaryButton} onClick={onGenerate}>Generate Recommendations</button>}</div></section>:<>
      <F06TypeTabs counts={counts} value={type} disabled={state.reviewPending} onChange={next=>void workflow.applyFilters({...state.filters,type:next})}/>
      {!approved&&<div className="relative ml-auto w-44 max-w-full"><ListFilter aria-hidden="true" className="pointer-events-none absolute left-2 top-3 h-4 w-4 text-[#356B54]"/><select aria-label="Review status" id="f06-filter-review" className="h-10 w-full min-w-0 appearance-none rounded-lg border border-[#D5DFD7] bg-white pl-7 pr-6 text-xs text-[#243B30] focus-visible:outline-2 focus-visible:outline-[#356B54] disabled:opacity-50" disabled={state.reviewPending} value={state.filters.reviewStatus??''} onChange={event=>void workflow.applyFilters({...state.filters,reviewStatus:event.target.value as typeof state.filters.reviewStatus||undefined})}><option value="">All statuses</option>{REVIEW_STATUSES.map(status=><option key={status} value={status}>{recommendationLabel(status)}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-3 h-4 w-4 text-[#356B54]"/></div>}
      {!approved&&(state.visibility==='HIDDEN'||(data?.hiddenCount??0)>0)&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF8F5] p-3 text-xs leading-5 text-[#57534E]"><p className="min-w-0 flex-1 basis-60">{state.visibility==='HIDDEN'?'Showing hidden pending recommendations of this type.':recommendationNumber(data!.hiddenCount)+(data!.hiddenCount===1?' pending recommendation is hidden.':' pending recommendations are hidden.')} They do not meet the present rules, or the same group was already decided.</p><button type="button" className={miningButton} disabled={state.reviewPending} onClick={()=>void workflow.setVisibility(state.visibility==='HIDDEN'?'DEFAULT':'HIDDEN')}>{state.visibility==='HIDDEN'?'Back to Review List':'Show Hidden'}</button></div>}
      <div ref={panel} id="f06-type-panel" role="tabpanel" aria-labelledby={'f06-type-'+type} className="min-w-0 space-y-4" aria-busy={state.loading||state.refreshing}>
        {state.error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{merchandiserMessage(state.error)}</p>}
        {state.loading&&!data?<p role="status" className="flex items-center gap-2 py-5 text-sm text-[#6D7974]"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none"/>Loading recommendations...</p>:data&&<>
          {!data.items.length?<div className="rounded-xl bg-[#FAF8F5] p-5 text-sm text-[#6D7974]"><p>{approved?'No approved '+copy.title.toLowerCase()+' recommendations found for this analysis.':state.filters.reviewStatus?'No recommendations match the selected review status.':'No '+copy.title.toLowerCase()+' recommendations found for this analysis.'}</p>{!approved&&state.filters.reviewStatus?<button type="button" className={miningButton+' mt-3'} onClick={()=>void workflow.applyFilters({...state.filters,reviewStatus:undefined})}>Clear Review Filter</button>:<p className="mt-2">{state.role==='Merchandiser'?'Choose another recommendation type.':'Choose another recommendation type.'}</p>}</div>:<F06RecommendationTable data={data} names={{...state.listNames,...state.names}} images={state.images} reviewBusy={state.reviewPending||state.detailLoading||state.reviewNeedsRefresh} reviewAction={state.reviewAction} showLayoutReadiness={approved} onReview={!approved&&state.role==='Merchandiser'?(id,action)=>void workflow.review(id,action):undefined} onOpen={(id,trigger)=>{detailTrigger.current=trigger;void workflow.openDetail(id);}}/>}
          <F06Pages data={data} label="recommendations" busy={state.loading||state.refreshing||state.reviewPending} onPage={page=>void workflow.setPage(page)}/>
        </>}
      </div>
    </>}
    {state.detailId!==null&&<F06RecommendationDetails key={state.detailId} state={state} workflow={workflow}/>}
    <F06ReviewToast message={state.reviewToast} detailId={state.detailId} onDismiss={workflow.dismissReviewToast}/>
  </section></div>;
}
