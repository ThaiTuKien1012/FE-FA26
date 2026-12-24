import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw, X, ChartColumn, ChevronDown } from 'lucide-react';
import { formatDate } from '../../../utils/dateTime';
import { miningButton, miningDate } from '../../f05/f05.display';
import type { EligibilityEvidence, RecView } from '../f06.types';
import type { RecommendationBrowseState, RecommendationBrowser } from '../f06.browse';
import { crossSellDirection, recommendationPurchaseEvidence, recommendationWarning } from '../f06.presentation';
import { detailExpiryScore, detailExpiryScoreChanged, detailPercentage } from '../f06.details.presentation';
import { F06ProductImage } from './F06ProductImage';
import { F06ReviewActions } from './F06ReviewForm';
import { F06SellingPriority } from './F06ExpiryPriority';
import { RecommendationBadge, recommendationLabel as label, recommendationNumber } from './F06ReadShared';

function AvailabilityWarnings({check,names,heading}:{check:EligibilityEvidence;names:Record<number,string>;heading?:string}){
  const productMessages=new Set(check.products.flatMap(product=>product.warnings.flatMap(message=>[message,`Product ${product.productId}: ${message}`])));
  const messages=[...new Set(check.warnings)].filter(message=>!productMessages.has(message));
  return messages.length>0?<>{heading&&<p className="mt-2 text-xs font-semibold text-amber-900">{heading}</p>}<ul className="mt-2 space-y-1 text-xs text-amber-900">{messages.map(message=><li key={message}>{recommendationWarning(message,names)}</li>)}</ul></>:null;
}
export function F06EligibilityCheck({title,check,names={},children}:{title:string;check:EligibilityEvidence;names?:Record<number,string>;technical?:boolean;children?:ReactNode}){
  return <section aria-label={title} className="min-w-0 border-t border-[#E7E2D8] pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-semibold">{title}</h3><RecommendationBadge status={check.status}/></div>
    <p className="mt-1 text-xs text-[#6D7974]">Checked {miningDate(check.checkedAt)}</p>
    <ul className="mt-3 divide-y divide-[#E7E2D8]">{check.products.map(product=><li key={product.productId} className="py-3 first:pt-0 last:pb-0"><div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2 text-sm"><div className="min-w-0 flex-1"><h4 className="break-words font-medium">{names[product.productId]||'Product name unavailable'}</h4><p className="mt-1 text-xs text-[#6D7974]">Sellable stock: <strong className="text-[#243B30]">{recommendationNumber(product.sellableQuantity)} {product.sellableQuantity===1?'unit':'units'} available</strong></p></div>{(check.products.some(value=>value.status!==check.status))&&<RecommendationBadge status={product.status}/>}</div>
      {product.productStatus!=='ACTIVE'&&<p className="mt-1 text-xs text-amber-900">{label(product.productStatus)} product</p>}
      {product.warnings.length>0&&<ul className="mt-2 space-y-1 text-xs text-amber-900">{[...new Set(product.warnings)].map(message=><li key={message}>{recommendationWarning(message,names)}</li>)}</ul>}
      {product.expiryStatus==='MISSING_METADATA'&&!product.warnings.length&&<p className="mt-2 text-xs text-amber-900">Required expiry information needs checking.</p>}
    </li>)}</ul><AvailabilityWarnings check={check} names={names}/>{children}
  </section>;
}
function Percent({value}:{value:Parameters<typeof detailPercentage>[0]}){const percent=detailPercentage(value);return <span title={'Recorded value: '+percent.exact}>{percent.display}</span>;}
function GenerationValue({saved,changed,checkedAt,sameDisplay,alignRight=false,stockChanged=false}:{saved:ReactNode;changed?:ReactNode;checkedAt:string;sameDisplay?:boolean;alignRight?:boolean;stockChanged?:boolean}){
 return <>
  <div className={'flex flex-wrap items-center gap-x-1.5 gap-y-1 break-words '+(alignRight?'justify-end':'')}>
   <span className={'min-w-0 '+(changed!==undefined?'text-[#6D7974]':'')} data-saved-value>{saved}</span>
   {changed!==undefined&&<><span aria-hidden="true" className="text-xs text-[#6D7974]">→</span><span className="sr-only"> changed to </span><span className="min-w-0" data-current-value>{changed}</span></>}
   {stockChanged&&<span className="ml-auto rounded-full bg-[#F4DFCF] px-2 py-0.5 text-xs font-medium text-[#984018]">Stock changed</span>}
  </div>
  {changed!==undefined&&<p className="mt-0.5 break-words text-xs font-normal text-[#6D7974]">{sameDisplay&&'Change below display precision. '}Checked <time dateTime={checkedAt}>{miningDate(checkedAt)}</time></p>}
 </>;
}
function ProductInformationAtGeneration({item,names}:{item:RecView;names:Record<number,string>}){
 const checks=[{label:'At generation',check:item.generationEligibility},{label:'Current check',check:item.currentEligibility}];
 const [atGeneration,currentCheck]=checks.map(({check})=>new Map(check.products.map(product=>[product.productId,product])));
 const stock=(quantity:number|undefined)=>quantity===undefined?'Unavailable':recommendationNumber(quantity)+(quantity===1?' unit':' units');
 const currentCheckedAt=item.currentEligibility.checkedAt;
 return <section aria-label="Product information at generation" className="space-y-3">
  <h4 className="text-base font-semibold text-[#243B30]">Product information at generation</h4>
  <p className="text-sm text-[#6D7974]">Recorded on <time dateTime={item.generationEligibility.checkedAt}>{miningDate(item.generationEligibility.checkedAt)}</time></p>
  {item.productIds.map(id=>{
   const name=names[id]||'Product name unavailable';
   const before=atGeneration.get(id),after=currentCheck.get(id);
   const beforeScore=detailExpiryScore(before?.expiryPriorityScore),afterScore=detailExpiryScore(after?.expiryPriorityScore);
   const scoreChanged=before&&after&&detailExpiryScoreChanged(before.expiryPriorityScore,after.expiryPriorityScore);
   const stockChanged=before!==undefined&&after!==undefined&&before.sellableQuantity!==after.sellableQuantity;
   const rows:[string,ReactNode,ReactNode?,boolean?][]=[
    ['Expiry Priority Score',beforeScore,scoreChanged?afterScore:undefined,scoreChanged&&beforeScore===afterScore],
    ['Sellable stock',stock(before?.sellableQuantity),stockChanged?stock(after.sellableQuantity):undefined],
   ];
   const availabilityChanged=before&&after&&before.status!==after.status;
   return <div key={id} data-product-at-generation={id} className="min-w-0 rounded-2xl bg-[#F2F4F1] p-3.5">
    <header className="flex items-start justify-between gap-2">
     <h5 className="min-w-0 break-words text-base font-semibold text-[#243B30]">{name}</h5>
     <div data-generation-metric="Availability" className="max-w-3/5 min-w-0 text-right text-xs text-[#243B30] [&_[data-status]]:max-w-full [&_[data-status]]:whitespace-normal [&_[data-status]]:px-1.5 [&_[data-status]]:py-0.5 [&_[data-status]]:[overflow-wrap:anywhere]">
      <span className="sr-only">Availability at generation</span>
      <GenerationValue saved={before?<RecommendationBadge status={before.status}/>:'Unavailable'} changed={availabilityChanged?<RecommendationBadge status={after.status}/>:undefined} checkedAt={currentCheckedAt} alignRight/>
     </div>
    </header>
    <dl className="mt-3 grid grid-cols-2 gap-3 tabular-nums">
     {rows.map(([metric,saved,changed,sameDisplay])=><div key={metric} data-generation-metric={metric} className="min-w-0">
      <dt className="break-words text-sm text-[#586C60]">{metric}</dt>
      <dd className="mt-2 min-w-0 text-base font-semibold text-[#243B30] sm:text-lg">
       <GenerationValue saved={saved} changed={changed} sameDisplay={sameDisplay} checkedAt={currentCheckedAt} stockChanged={metric==='Sellable stock'&&stockChanged}/>
      </dd>
     </div>)}
    </dl>
    {[before,after].map((product,index)=>{
     if(!product)return null;
     const warnings=[...new Set(product.warnings)].map(message=>recommendationWarning(message,names));
     if(product.expiryStatus==='MISSING_METADATA'&&!warnings.length)warnings.push('Required expiry information needs checking.');
     if(product.productStatus!=='ACTIVE')warnings.unshift(label(product.productStatus)+' product');
     return warnings.length>0&&<ul key={checks[index].label} className="mt-2 space-y-1 text-xs text-amber-900">
      {warnings.map((warning,indexOfWarning)=><li key={indexOfWarning}><span className="font-semibold">{checks[index].label}: </span>{warning}</li>)}
     </ul>;
    })}
   </div>;
  })}
  {checks.map(({label,check})=><AvailabilityWarnings key={label} check={check} names={names} heading={label+' stock warnings'}/>)}
 </section>;
}
function AnalysisInformation({item,names}:{item:RecView;names:Record<number,string>}){
 const metrics=[
  ['Historical utility',recommendationNumber(item.utility)],
  ['Analysis date',item.sources[0]?formatDate(item.sources[0].analysisDate):'Not recorded'],
 ];
 return <details data-recommendation-analysis className="group/analysis border-t border-[#E7E2D8] pt-3">
  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg py-1 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[#356B54] [&::-webkit-details-marker]:hidden">
   <ChartColumn aria-hidden="true" className="h-4 w-4 shrink-0 text-[#6D7974]"/>
   <span className="flex-1">Analysis information</span>
   <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-[#6D7974] transition-transform group-open/analysis:rotate-180"/>
  </summary>
  <div className="mt-3 space-y-3">
   <dl className="grid auto-rows-fr grid-cols-2 gap-2">{metrics.map(([title,value])=><div key={title} className="min-w-0 rounded-xl bg-[#EFF5F1] p-3">
    <dt className="text-xs text-[#586C60]">{title}</dt><dd className="mt-1 break-words text-lg font-semibold text-[#243B30]">{value}</dd>
   </div>)}</dl>
   <p className="text-xs text-[#6D7974]">Utility score is not revenue or profit.</p>
   {item.seasonEnded&&<section aria-label="Ended seasons" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
    <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0"/>
    {item.endedSeasons?.length>0?<ul className="min-w-0 space-y-1">
     {item.endedSeasons.map(season=><li key={season.seasonId} className="flex flex-wrap gap-x-2 break-words">
      <span className="min-w-0 font-medium">{season.name}</span><time dateTime={season.endDate} className="tabular-nums">{formatDate(season.endDate)}</time>
     </li>)}
    </ul>:<p>Season has ended. Details unavailable.</p>}
   </section>}
   <ProductInformationAtGeneration item={item} names={names}/>
  </div>
 </details>;
}
export function F06RecommendationDetailContent({item,names={},images={},savedNotice}:{compact?:boolean;technical?:boolean;item:RecView;names?:Record<number,string>;images?:Record<number,string>;reviewContent?:ReactNode;savedNotice?:string}){
 const direction=crossSellDirection(item),evidence=recommendationPurchaseEvidence(item,names),single=item.productIds.length===1,check=item.currentEligibility;
 const fields:[string,ReactNode,string][]=[
  [single?'Times purchased':'Bought together',evidence.countsAvailable?recommendationNumber(item.evidence.supportCount)+' transactions':'Unavailable',evidence.countsAvailable?'Out of '+recommendationNumber(item.evidence.totalTransactions)+' analyzed':'Historical purchase data unavailable'],
  ['Purchase frequency',evidence.countsAvailable&&item.evidence.supportRatio!==null?<Percent value={item.evidence.supportRatio}/>:'Unavailable','Of all analyzed transactions']
 ];
 if(direction)fields.push(['Add-on purchase rate',evidence.directionalAvailable?<Percent value={item.evidence.confidence}/>:'Unavailable',evidence.directionalAvailable?recommendationNumber(item.evidence.supportCount)+' of '+recommendationNumber(item.evidence.anchorSupportCount)+' purchases included add-ons':'Add-on purchase data unavailable']);
 return <div data-readiness={item.readyForConsumption?'ready':'not-ready'} className="space-y-5">
  <section aria-label="Recommended products"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-semibold">Recommended products</h3><RecommendationBadge status={check.status}/></div>
   <ul aria-label="Products in this suggestion" className="mt-3 divide-y divide-[#E7E2D8]">{item.productIds.map(id=>{const product=check.products.find(p=>p.productId===id);return <li key={id} className="flex min-w-0 items-start gap-3 py-3"><div className="w-14 shrink-0"><F06ProductImage compactFallback id={id} name={names[id]||'Product name unavailable'} imageUrl={images[id]}/></div><div className="min-w-0 flex-1"><p className="break-words text-sm font-semibold">{names[id]||'Product name unavailable'}</p>{direction&&<p className="mt-1 text-xs text-[#356B54]">{id===direction.anchor?'Starting product':'Suggested additions'}</p>}<p className="mt-1 text-xs text-[#6D7974]">Sellable stock: {product?recommendationNumber(product.sellableQuantity):'Unavailable'} units</p>{product&&<><div className="mt-2"><RecommendationBadge status={product.status}/></div>{product.productStatus!=='ACTIVE'&&<p className="mt-1 text-xs text-amber-900">{label(product.productStatus)} product</p>}{product.warnings.length>0&&<ul className="mt-2 space-y-1 text-xs text-amber-900">{[...new Set(product.warnings)].map(message=><li key={message}>{recommendationWarning(message,names)}</li>)}</ul>}{product.expiryStatus==='MISSING_METADATA'&&!product.warnings.length&&<p className="mt-1 text-xs text-amber-900">Required expiry information needs checking.</p>}</>}</div></li>;})}</ul>
   <p className="mt-2 text-xs text-[#6D7974]">Stock checked {miningDate(check.checkedAt)}</p><AvailabilityWarnings check={check} names={names}/>
   <div className="mt-3 empty:hidden"><F06SellingPriority ids={item.productIds} names={names}/></div>
  </section>
  <section aria-label="Historical purchase evidence" data-evidence-status={item.evidence.status}><h3 className="text-base font-semibold">Why this recommendation?</h3><dl className={'mt-3 grid auto-rows-fr gap-2 '+(fields.length===3?'grid-cols-1 sm:grid-cols-3':'grid-cols-2')}>{fields.map(([title,value,caption])=><div key={title} className="flex min-w-0 flex-col rounded-xl bg-[#EFF5F1] p-3"><dt className="text-xs text-[#586C60]">{title}</dt><dd className="mt-1 break-words text-lg font-semibold text-[#243B30]">{value}</dd><dd className="mt-auto pt-2 text-xs leading-5 text-[#586C60]">{caption}</dd></div>)}</dl></section>
  {item.reviewStatus!=='PENDING_REVIEW'&&<section aria-label="Saved Decision" className="rounded-xl bg-[#F6F8F5] p-3"><p className="text-sm font-semibold">{label(item.reviewStatus)}{item.reviewedAt&&<span className="ml-2 text-xs font-normal text-[#6D7974]">{miningDate(item.reviewedAt)}</span>}</p><p role="status" className="mt-1 text-xs text-[#6D7974]">{item.reviewStatus==='APPROVED'?(item.readyForConsumption?'Approved and ready for layout.':'Saved approval is not currently ready for Layout. Check current availability.') :savedNotice??'Recommendation rejected. Your decision has been saved.'}</p></section>}
  <AnalysisInformation item={item} names={names}/>

 </div>;
}
export function F06RecommendationDetails({state,workflow}:{state:RecommendationBrowseState;workflow:RecommendationBrowser}){
  const dialog=useRef<HTMLDialogElement>(null);
  const body=useRef<HTMLDivElement>(null),scrollTop=useRef(0);
  useLayoutEffect(()=>{
    if(state.reviewPending&&body.current)body.current.scrollTop=scrollTop.current;
  },[state.detail,state.reviewPending]);
  const close=()=>{if(!state.reviewPending)workflow.closeDetail();};
  const closeRef=useRef(close);closeRef.current=close;
  useEffect(()=>{
    const node=dialog.current,overflow=document.body.style.overflow;
    const cancel=(event:Event)=>{event.preventDefault();closeRef.current();};
    const keydown=(event:KeyboardEvent)=>{
      if(event.key==='Tab'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&node?.open){
        const controls=[...node.querySelectorAll<HTMLElement>('button:not(:disabled),textarea:not(:disabled),input:not(:disabled),select:not(:disabled),summary,[tabindex="0"]')].filter(control=>control.getClientRects().length>0);
        const first=controls[0],last=controls.at(-1),focused=document.activeElement;
        if(!first){event.preventDefault();node.focus();return;}
        if(!node.contains(focused)||(event.shiftKey?focused===first:focused===last)){event.preventDefault();(event.shiftKey?last:first)?.focus();}
      }
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeRef.current();}
    };
    node?.addEventListener('cancel',cancel);document.addEventListener('keydown',keydown,true);node?.showModal();document.body.style.overflow='hidden';
    return()=>{document.removeEventListener('keydown',keydown,true);node?.removeEventListener('cancel',cancel);node?.close();document.body.style.overflow=overflow;};
  },[]);
  const reviewing=state.role==='Merchandiser'&&state.detail?.reviewStatus==='PENDING_REVIEW'&&!state.detailLoading&&!state.detailError;
  return <dialog ref={dialog} tabIndex={-1} data-recommendation-detail={state.detailId} aria-labelledby="f06-detail-title" aria-modal="true" className="fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-[800px] flex-col overflow-hidden rounded-2xl border border-[#E7E2D8] bg-white p-0 text-[#191C1B] shadow-xl backdrop:bg-black/30 open:flex">
    <header className="z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E7E2D8] bg-white p-4 sm:px-5"><div className="flex min-w-0 flex-wrap items-center gap-2"><h2 id="f06-detail-title" className="text-lg font-semibold">Recommendation Details</h2>{state.detail&&<RecommendationBadge status={state.detail.reviewStatus}/>}</div><div className="flex items-center gap-1"><button type="button" aria-label="Refresh details" title="Refresh details" disabled={state.detailLoading||state.reviewPending} className="rounded-lg p-2 text-[#356B54] hover:bg-[#EDF5F0] focus-visible:outline-2 disabled:opacity-50" onClick={()=>void workflow.openDetail(state.detailId!,false,true)}><RefreshCw aria-hidden="true" className={'h-4 w-4 '+(state.detailLoading?'animate-spin motion-reduce:animate-none':'')}/></button><button type="button" aria-label="Close recommendation details" title="Close" autoFocus disabled={state.reviewPending} className="rounded-lg p-2 hover:bg-[#EDF5F0] focus-visible:outline-2 disabled:opacity-50" onClick={close}><X aria-hidden="true" className="h-5 w-5"/></button></div></header>
    <div ref={body} onScroll={event=>{scrollTop.current=event.currentTarget.scrollTop;}} style={{overflowAnchor:state.reviewPending?'none':undefined}} className="min-h-0 space-y-4 overflow-y-auto p-4 sm:p-5" data-detail-body>
      {state.reviewError&&<p role="alert" className="text-sm text-red-800">{state.reviewError}</p>}
      {state.reviewNotice&&<p role="status" className="text-sm text-[#1E3A2F]">{state.reviewNotice}</p>}
      {state.nextError&&<p role="alert" className="text-sm text-red-800">{state.nextError}</p>}
      {state.nextMessage&&<p role="status" className="text-sm text-[#6D7974]">{state.nextMessage}</p>}
      {state.detailLoading?<p role="status" className="text-sm text-[#6D7974]">Loading recommendation details...</p>:state.detailError?<p role="alert" className="text-sm text-red-800">{state.detailError}</p>:state.detail&&<>
        {state.namesLoading&&<p role="status" className="text-xs text-[#6D7974]">Loading product names...</p>}{state.namesUnavailable&&<p className="text-xs text-[#6D7974]">Some product names are unavailable. The saved product records are retained.</p>}
        <F06RecommendationDetailContent item={state.detail} names={state.names} images={state.images} savedNotice={state.reviewNotice||undefined} reviewContent={state.role==='Store Admin'&&state.detail.reviewStatus==='PENDING_REVIEW'?<section aria-label="Your Decision" className="border-t border-[#E7E2D8] pt-4"><h3 className="text-base font-semibold">Your Decision</h3><p className="mt-2 text-sm text-[#6D7974]">Review decisions are managed by the Merchandiser.</p></section>:null}/>
      </>}
    </div>
    {reviewing?<footer aria-label="Decision actions" className="flex shrink-0 flex-wrap justify-end gap-2 [&>button]:h-11 [&>button]:w-[132px] [&>button]:max-w-[calc(50%-4px)] border-t border-[#E7E2D8] bg-white p-3 sm:px-5"><F06ReviewActions state={state} workflow={workflow}/></footer>:state.role==='Merchandiser'&&state.reviewedId===state.detailId&&state.detail?.reviewStatus!=='PENDING_REVIEW'&&<footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-[#E7E2D8] bg-white p-3 sm:px-5"><button type="button" className={miningButton} disabled={state.nextLoading||state.detailLoading||state.reviewPending} onClick={()=>void workflow.reviewNext()}>{state.nextLoading?'Finding next suggestion...':'Review Next'}</button><button type="button" className={miningButton} disabled={state.reviewPending} onClick={close}>Back to Recommendations</button></footer>}
  </dialog>;
}
