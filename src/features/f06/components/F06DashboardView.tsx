import {useEffect,useLayoutEffect,useRef} from 'react';
import { merchandiserMessage } from '../../../utils/merchandiserCopy';
import { Loader2, PackageSearch, RefreshCw, ListFilter, ChevronDown } from 'lucide-react';
import { miningButton, miningPrimaryButton } from '../../f05/f05.display';
import type { RecommendationBrowser, RecommendationBrowseState } from '../f06.browse';
import { REVIEW_STATUSES } from '../f06.validation';
import { recommendationTypeCopy } from '../f06.presentation';
import { F06Pages } from './F06Pages';
import { F06RankedSource } from './F06RankedSource';
import { F06RecommendationTable } from './F06RecommendationTable';
import { F06RecommendationDetails } from './F06RecommendationDetails';
import { F06ReviewToast } from './F06ReviewToast';
import { F06TypeTabs } from './F06TypeTabs';
import { recommendationLabel } from './F06ReadShared';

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
  const data=state.list,type=state.filters.type??'BUNDLE',copy=recommendationTypeCopy[type];
  if(state.role!=='Merchandiser'&&state.role!=='Store Admin')return <p role="alert">Recommendations are unavailable for this role.</p>;
  if(!state.sourceRun&&!state.sourceLoading)return <section className="space-y-4 rounded-2xl border border-[#E7E2D8] bg-white p-4 sm:p-5"><F06RankedSource state={state} workflow={workflow} onSelectRun={onSelectRun} onChooseAnalysis={onChooseAnalysis}/>{state.error&&<p role="alert" className="text-sm text-red-800">{merchandiserMessage(state.error)}</p>}</section>;
  return <div className="space-y-4"><F06RankedSource state={state} workflow={workflow} onSelectRun={onSelectRun} onChooseAnalysis={onChooseAnalysis}/><section aria-labelledby="f06-dashboard-title" className="min-w-0 space-y-5 rounded-2xl border border-[#E7E2D8] bg-white p-4 shadow-sm sm:p-6">
    {state.reviewError&&state.detailId===null&&<p role="alert" className="text-sm text-red-800">{state.reviewError}</p>}
    <header className="flex flex-wrap items-center justify-between gap-2"><div><h2 id="f06-dashboard-title" className="text-xl font-semibold">Recommendation Library</h2></div>{state.runTotal!==null&&<div className="flex flex-wrap gap-2"><button type="button" className={miningButton} disabled={state.loading||state.refreshing||state.reviewPending||state.availabilityLoading} onClick={()=>void workflow.refresh(true)}><RefreshCw aria-hidden="true" className="mr-1.5 inline h-4 w-4"/>Refresh</button></div>}</header>
    {state.sourceLoading?<p role="status" className="text-sm text-[#6D7974]">Checking selected analysis...</p>:!state.sourceRun?<>{state.error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{merchandiserMessage(state.error)}</p>}<p className="text-sm text-[#6D7974]">Choose a completed analysis to view its recommendations.</p></>:state.availabilityLoading?<p role="status" className="py-6 text-sm text-[#6D7974]">Checking saved recommendations...</p>:state.runTotal===null?<div className="space-y-3 rounded-xl border border-[#E7E2D8] p-4"><p role="alert" className="text-sm text-red-800">{state.availabilityError||'Saved recommendations have not been checked yet.'}</p><button type="button" className={miningButton} onClick={()=>void workflow.refresh(true)}>Retry Recommendations</button></div>:state.runTotal===0?<section data-run-empty aria-labelledby="f06-empty-title" className="rounded-2xl border border-[#DDE8DF] bg-[#F4F8F5] px-5 py-8 text-center sm:px-10"><PackageSearch aria-hidden="true" className="mx-auto h-10 w-10 text-[#356B54]"/><h3 id="f06-empty-title" className="mt-4 text-xl font-semibold text-[#1E3A2F]">{generationAttempted?'No Recommendations Found':state.role==='Merchandiser'?'Ready to Generate Recommendations':'Awaiting Recommendations'}</h3><p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-[#47564D]">{generationAttempted?"No recommendations met your store's rules. Review the generation feedback or choose other recommendation types before trying again.":state.role==='Merchandiser'?'Your analysis is complete. Turn the discovered product combinations into recommendations for your store.':'This analysis is complete and awaiting recommendations from your Merchandiser. You can view them once they are generated.'}</p><div className="mt-5 flex flex-wrap justify-center gap-2">{state.role==='Merchandiser'&&onGenerate&&<button type="button" className={miningPrimaryButton} onClick={onGenerate}>Generate Recommendations</button>}</div></section>:<>
      <F06TypeTabs value={type} disabled={state.reviewPending} onChange={next=>void workflow.applyFilters({...state.filters,type:next})}/>
      <div aria-label="Recommendation filters" className="flex flex-col gap-3 rounded-xl border border-[#DDE5DE] bg-[#F4F7F4] p-3 sm:flex-row sm:items-center sm:justify-between"><p aria-live="polite" className="text-sm text-[#243B30]">{state.loading?'Loading recommendations...':data?<><strong className="font-semibold">{data.totalElements.toLocaleString('en-US')}</strong> recommendations</>:'Recommendations unavailable'}</p><div className="grid min-w-0 grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3 sm:flex sm:items-center">
       <div className="relative min-w-0 sm:w-44"><ListFilter aria-hidden="true" className="pointer-events-none absolute left-2 top-3 h-4 w-4 text-[#356B54]"/><select aria-label="Review status" id="f06-filter-review" className="h-10 w-full min-w-0 appearance-none rounded-lg border border-[#D5DFD7] bg-white pl-7 pr-6 text-xs text-[#243B30] focus-visible:outline-2 focus-visible:outline-[#356B54] disabled:opacity-50" disabled={state.reviewPending} value={state.filters.reviewStatus??''} onChange={event=>void workflow.applyFilters({...state.filters,reviewStatus:event.target.value as typeof state.filters.reviewStatus||undefined})}><option value="">All statuses</option>{REVIEW_STATUSES.map(status=><option key={status} value={status}>{recommendationLabel(status)}</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-3 h-4 w-4 text-[#356B54]"/></div>
       <div className="relative min-w-0 sm:w-32"><select aria-label="Items per page" id="f06-filter-size" className="h-10 w-full min-w-0 appearance-none rounded-lg border border-[#D5DFD7] bg-white pl-2 pr-6 text-xs text-[#243B30] focus-visible:outline-2 focus-visible:outline-[#356B54] disabled:opacity-50" disabled={state.reviewPending} value={state.filters.pageSize??20} onChange={event=>void workflow.applyFilters({...state.filters,pageSize:Number(event.target.value)})}>{[10,20,50,100].map(size=><option key={size} value={size}>{size} per page</option>)}</select><ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2 top-3 h-4 w-4 text-[#356B54]"/></div>
      </div></div>
      <div ref={panel} id="f06-type-panel" role="tabpanel" aria-labelledby={'f06-type-'+type} className="min-w-0 space-y-4" aria-busy={state.loading||state.refreshing}>
        {state.error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{merchandiserMessage(state.error)}</p>}
        {state.loading&&!data?<p role="status" className="flex items-center gap-2 py-5 text-sm text-[#6D7974]"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none"/>Loading recommendations...</p>:data&&<>
          {!data.items.length?<div className="rounded-xl bg-[#FAF8F5] p-5 text-sm text-[#6D7974]"><p>{state.filters.reviewStatus?'No recommendations match the selected review status.':'No '+copy.title.toLowerCase()+' recommendations found for this analysis.'}</p>{state.filters.reviewStatus?<button type="button" className={miningButton+' mt-3'} onClick={()=>void workflow.applyFilters({...state.filters,reviewStatus:undefined})}>Clear Review Filter</button>:<p className="mt-2">{state.role==='Merchandiser'?'Choose another recommendation type.':'Choose another recommendation type.'}</p>}</div>:<F06RecommendationTable data={data} names={{...state.listNames,...state.names}} images={state.images} reviewBusy={state.reviewPending||state.detailLoading||state.reviewNeedsRefresh} reviewAction={state.reviewAction} onReview={state.role==='Merchandiser'?(id,action)=>void workflow.review(id,action):undefined} onOpen={(id,trigger)=>{detailTrigger.current=trigger;void workflow.openDetail(id);}}/>}
          <F06Pages data={data} label="recommendations" busy={state.loading||state.refreshing||state.reviewPending} onPage={page=>void workflow.setPage(page)}/>
        </>}
      </div>
    </>}
    {state.detailId!==null&&<F06RecommendationDetails key={state.detailId} state={state} workflow={workflow}/>}
    <F06ReviewToast message={state.reviewToast} detailId={state.detailId} onDismiss={workflow.dismissReviewToast}/>
  </section></div>;
}
