import { reviewRejectButton, reviewApproveButton } from './F06ReviewForm';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ArrowRight, Check, X, Loader2 } from 'lucide-react';
import type { RecPage, RecView } from '../f06.types';
import { crossSellDirection, productNames, recommendationLabels, recommendationRationale, recommendationTypeCopy } from '../f06.presentation';
import { F06PlainReasons } from './F06Evidence';
import { F06ProductTiles } from './F06ProductImage';
import { RecommendationBadge } from './F06ReadShared';
import { useProductExpiry } from './F06ExpiryContext';

function RecommendationCardFrame({item,reviewing,children}:{item:RecView;reviewing:boolean;children:ReactNode}) {
  const node=useRef<HTMLElement>(null),height=useRef<number|undefined>(undefined);
  useLayoutEffect(()=>{
    if(reviewing&&node.current)height.current=node.current.getBoundingClientRect().height;
  },[reviewing]);
  // Retain this mounted card's height when saved actions disappear, including at the bottom of the page.
  return <article ref={node} style={{minHeight:height.current}} data-product-group data-recommendation-card data-type={item.type} className="relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#DDE5DE] bg-white p-4 shadow-sm sm:p-5">{children}</article>;
}

/** One saved candidate per card. Never merge types, directions, decisions or versions. */
export function F06RecommendationCards({data,names={},images={},onOpen,onReview,reviewBusy=false,reviewAction,showLayoutReadiness=false}:{compact?:boolean;grouped?:boolean;data:RecPage;names?:Record<number,string>;images?:Record<number,string>;onOpen:(id:number,trigger:HTMLButtonElement)=>void;onReview?:(id:number,action:'approve'|'reject')=>void;reviewBusy?:boolean;showLayoutReadiness?:boolean;reviewAction?:{id:number;action:'approve'|'reject'}|null}) {
  const {confirmed}=useProductExpiry(data.items.flatMap(item=>item.productIds)),priority=new Set(Object.keys(confirmed).map(Number));
  return <div aria-label="Product recommendation cards" className="grid items-stretch gap-4 lg:grid-cols-2">{data.items.map((item,index)=>{
    const direction=crossSellDirection(item),title=productNames(item.productIds,names);
    return <RecommendationCardFrame key={item.recommendationId} item={item} reviewing={reviewAction?.id===item.recommendationId}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2"><RecommendationBadge status={item.reviewStatus}/><RecommendationBadge status={item.currentEligibility.status}/>{item.readyForConsumption&&<span data-layout-ready className="rounded-full bg-[#EDF5F0] px-2.5 py-1 text-xs font-semibold text-[#1E3A2F]">Ready for Layout</span>}{showLayoutReadiness&&!item.readyForConsumption&&<span className="rounded-full bg-[#FAF4E7] px-2.5 py-1 text-xs font-semibold text-[#805614]">Not Ready for Layout</span>}</div>
        <button type="button" data-candidate-id={item.recommendationId} data-group-open={index} data-rank={item.rank??undefined} aria-haspopup="dialog" aria-label={'View Details for '+recommendationTypeCopy[item.type].title+' - '+title} disabled={reviewBusy} onClick={event=>{event.currentTarget.focus({preventScroll:true});onOpen(item.recommendationId,event.currentTarget);}} className="ml-auto shrink-0 rounded-lg border border-[#D5DFD7] px-2.5 py-1.5 text-xs font-semibold text-[#356B54] hover:bg-[#EDF5F0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:opacity-50 enabled:after:absolute enabled:after:inset-0 enabled:after:rounded-2xl enabled:after:content-[''] enabled:hover:after:bg-[#1E3A2F]/[0.03]">View Details</button>
      </div>
      <p data-retail-proposal className="mt-3 line-clamp-3 break-words text-sm font-medium leading-6 text-[#57534E]" title={recommendationRationale(item,names)}>{recommendationRationale(item,names)}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span data-recommendation-label title={item.analysis?recommendationLabels[item.analysis.label].description:undefined} className="rounded-full border border-[#D5DFD7] px-2.5 py-1 font-semibold text-[#356B54]">{item.analysis?recommendationLabels[item.analysis.label].title:'Label: Not available'}</span>{item.ruleCheck?.createdUnderOlderRules&&<span className="rounded-full bg-[#FAF4E7] px-2.5 py-1 font-semibold text-[#805614]">Created under older rules</span>}</div>
      {item.analysis&&<F06PlainReasons analysis={item.analysis} className="text-xs leading-5 text-[#6D7974]"/>}
      {direction?<div aria-label="Cross-sell direction" className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 sm:gap-3">
        <div className="min-w-0"><p className="mb-2 text-xs font-medium text-[#6D7974]">Starting product</p><div className="[&>div]:grid-cols-1"><F06ProductTiles retail ids={[direction.anchor]} names={names} images={images} expiryPriority={priority}/></div></div>
        <ArrowRight aria-hidden="true" className="mt-10 h-4 w-4 shrink-0 text-[#356B54]"/>
        <div className="min-w-0"><p className="mb-2 text-xs font-medium text-[#6D7974]">Suggested additions</p><div className="[&>div]:grid-cols-1 sm:[&>div]:grid-cols-2"><F06ProductTiles retail ids={direction.targets} limit={direction.targets.length} names={names} images={images} expiryPriority={priority}/></div></div>
      </div>:<div className="mt-3 max-w-md"><F06ProductTiles retail ids={item.productIds} names={names} images={images} expiryPriority={priority}/></div>}
      {onReview&&item.reviewStatus==='PENDING_REVIEW'&&<footer className="relative z-10 mt-auto grid grid-cols-2 gap-2 pt-3"><button type="button" className={reviewRejectButton+' flex h-11 w-full items-center justify-center'} disabled={reviewBusy} aria-busy={reviewAction?.id===item.recommendationId&&reviewAction.action==='reject'} onClick={event=>{event.stopPropagation();onReview(item.recommendationId,'reject');}}>{reviewAction?.id===item.recommendationId&&reviewAction.action==='reject'?<Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none"/>:<X aria-hidden="true" className="h-4 w-4 shrink-0"/>}{reviewAction?.id===item.recommendationId&&reviewAction.action==='reject'?'Saving...':'Reject'}</button><button type="button" className={reviewApproveButton+' flex h-11 w-full items-center justify-center'} disabled={reviewBusy||item.currentEligibility.status!=='ELIGIBLE'} aria-busy={reviewAction?.id===item.recommendationId&&reviewAction.action==='approve'} title={item.currentEligibility.status!=='ELIGIBLE'?'Approval requires eligible products':undefined} onClick={event=>{event.stopPropagation();onReview(item.recommendationId,'approve');}}>{reviewAction?.id===item.recommendationId&&reviewAction.action==='approve'?<Loader2 aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none"/>:<Check aria-hidden="true" className="h-4 w-4 shrink-0"/>}{reviewAction?.id===item.recommendationId&&reviewAction.action==='approve'?'Saving...':'Approve'}</button></footer>}
    </RecommendationCardFrame>;
  })}</div>;
}
