import { useEffect } from 'react';
import { Check, X } from 'lucide-react';
import { miningButton } from '../../f05/f05.display';
import type { RecommendationBrowseState, RecommendationBrowser } from '../f06.browse';
import { productNames } from '../f06.presentation';
const reviewButton='inline-flex items-center justify-center gap-2 rounded-xl border border-transparent px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
export const reviewRejectButton=reviewButton+' bg-[#FEE2E2] text-[#B91C1C] hover:enabled:bg-[#FECACA] active:enabled:bg-[#FCA5A5] focus-visible:ring-[#B91C1C]';
export const reviewApproveButton=reviewButton+' bg-[#DCFCE7] text-[#166534] hover:enabled:bg-[#BBF7D0] active:enabled:bg-[#86EFAC] focus-visible:ring-[#166534]';
type Props={state:RecommendationBrowseState;workflow:RecommendationBrowser};
export function F06ReviewActions({state,workflow}:Props){
 const detail=state.detail;
 if(state.role!=='Merchandiser'||!detail||detail.reviewStatus!=='PENDING_REVIEW')return null;
 const busy=state.reviewPending||state.reviewNeedsRefresh||state.detailLoading,eligible=detail.currentEligibility.status==='ELIGIBLE',confirmation=state.reviewConfirmation;
 if(confirmation)return <><button type="button" className={miningButton} disabled={state.reviewPending} onClick={()=>state.reviewOnly?workflow.closeDetail():workflow.cancelReview()}>Cancel</button><button id="f06-confirm-decision" type="button" className={confirmation.action==='approve'?reviewApproveButton:reviewRejectButton} disabled={busy||(confirmation.action==='approve'&&!eligible)} onClick={()=>void workflow.confirmReview()}>{confirmation.action==='approve'?<Check aria-hidden="true" className="h-4 w-4 shrink-0"/>:<X aria-hidden="true" className="h-4 w-4 shrink-0"/>}{state.reviewPending?'Saving decision...':confirmation.action==='approve'?'Confirm Approval':'Confirm Rejection'}</button></>;
 return <><button type="button" className={reviewRejectButton} disabled={busy} onClick={()=>workflow.prepareReview('reject')}><X aria-hidden="true" className="h-4 w-4 shrink-0"/>Reject</button><button type="button" className={reviewApproveButton} disabled={busy||!eligible} onClick={()=>workflow.prepareReview('approve')}><Check aria-hidden="true" className="h-4 w-4 shrink-0"/>Approve</button></>;
}
export function F06ReviewForm({state,workflow,footerActions=false}:Props&{footerActions?:boolean}){
 const confirmation=state.reviewConfirmation,detail=state.detail;
 useEffect(()=>{if(confirmation)document.getElementById('f06-confirm-decision')?.focus();},[confirmation]);
 if(state.role!=='Merchandiser'||!detail||detail.reviewStatus!=='PENDING_REVIEW')return null;
 return <section aria-label="Review decision" className="space-y-3">

 {confirmation?<div id="f06-review-confirmation" aria-label="Confirm recommendation review" className="space-y-3"><h3 className="text-lg font-semibold">{confirmation.action==='approve'?'Approve this recommendation?':'Reject this recommendation?'}</h3><p className="break-words text-sm">{productNames(detail.productIds,state.names)}</p><p className="text-sm text-[#6D7974]">This decision is final. Approval does not publish a campaign or reserve inventory.</p></div>:detail.currentEligibility.status!=='ELIGIBLE'?<p className="text-sm text-amber-900">Approval is unavailable. Check Current Availability. You may still reject this suggestion.</p>:null}
 {state.reviewNeedsRefresh&&<p role="alert">Refresh details successfully before making another decision.</p>}
 {!footerActions&&<div className="flex flex-wrap justify-end gap-2"><F06ReviewActions state={state} workflow={workflow}/></div>}
 </section>;
}
