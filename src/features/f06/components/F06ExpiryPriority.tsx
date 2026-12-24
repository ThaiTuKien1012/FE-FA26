import { useId } from 'react';
import { Bell, Loader2, RefreshCw } from 'lucide-react';
import type { RecExpiryBatch, RecExpiryPage } from '../f06.types';
import { calendarDay, daysUntilExpiry, expiryLabel, visibleExpiryWarnings, quantityLabel } from '../f06.expiry.presentation';
import { recommendationWarning } from '../f06.presentation';
import { formatDate } from '../../../utils/dateTime';
import { miningButton, miningDate } from '../../f05/f05.display';
import { useF06Expiry, useProductExpiry } from './F06ExpiryContext';
import { F06ProductImage } from './F06ProductImage';
import { confirmedProductBatches, type LiveExpiryState, type ProductExpiryById } from '../f06.expiry';

export function F06ExpiryNotice(){
  const context=useF06Expiry();if(!context)return null;
  return <F06ExpiryNoticeContent state={context.state} onOpen={context.openAlerts}/>;
}
export function F06ExpiryNoticeContent({state,onOpen}:{state:LiveExpiryState;onOpen:()=>void}){
  const id=useId(),data=state.summary,loading=state.loading||!data&&!state.error;
  const confirmed=!loading&&!state.error?data:null;
  const count = confirmed?.totalElements;
  const due = Boolean(count), incomplete = Boolean(confirmed?.warnings.length);
  const status = loading ? 'loading' : state.error ? 'error' : due ? 'due' : incomplete ? 'warning' : 'empty';
  const summary = loading ? 'Checking expiry alerts...' : state.error ? 'Expiry alerts are temporarily unavailable.' : count ?
    quantityLabel(count,'batch','batches') + (count === 1 ? ' needs attention' : ' need attention') :
    incomplete ? 'No confirmed due batches. Inventory information is incomplete.' : 'No batches currently require selling priority.';
  const Icon = loading ? Loader2 : Bell;
  return <button type="button" data-expiry-notice data-expiry-state={status} data-due-count={count} aria-haspopup="dialog" aria-labelledby={id+"-title "+id+"-summary"} onClick={onOpen}
    className="inline-flex h-12 max-w-full items-center gap-2 rounded-xl border border-[#E7E2D8] bg-white px-3 text-sm font-semibold text-[#243B30] hover:bg-[#F5F7F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54]">
    <Icon aria-hidden="true" className={"h-4 w-4 shrink-0 "+(loading?"animate-spin motion-reduce:animate-none":due?"text-amber-700":"text-[#66816F]")}/>
    <span id={id+"-title"}>Expiry Alerts</span>
    {due && <span aria-hidden="true" className="rounded-full bg-amber-50 px-2 py-0.5 tabular-nums text-amber-900">{count?.toLocaleString("en-US")}</span>}
    {(status === 'error' || status === 'warning') && <span aria-hidden="true" className="text-xs text-amber-800">{status === 'error' ? 'Unavailable' : 'Incomplete'}</span>}
    <span id={id+"-summary"} aria-live="polite" aria-atomic="true" className="sr-only">{summary}</span>
  </button>;
}
export function ExpiryInventoryNotes({warnings,names}:{warnings:string[];names:Record<number,string>}){
  const messages = [...new Set(visibleExpiryWarnings(warnings))];
  if (!messages.length) return null;
  return <details className="rounded-lg bg-[#FAF8F5] px-3 py-2 text-sm text-amber-900">
    <summary className="cursor-pointer font-medium">Inventory notes ({messages.length})</summary>
    <ul className="mt-2 space-y-2 text-xs">{messages.map(message => <li key={message}>{recommendationWarning(message,names)}</li>)}</ul>
  </details>;
}
export function F06ExpiryBatchCard({batch,data,name,imageUrl}:{batch:RecExpiryBatch;data:Pick<RecExpiryPage,"asOfDate">;name:string;imageUrl?:string}){
  const days = daysUntilExpiry(batch.expiryDate,data.asOfDate);
  const push = calendarDay(batch.pushDay) === null ? null : batch.daysToPush;
  const pushStatus = push === null ? "Unavailable" : push < 0 ? quantityLabel(-push,"day") + " overdue" : push === 0 ? "Due today" : quantityLabel(push,"day") + " left";
  return <li data-expiry-batch={batch.batchId} className="min-w-0 rounded-xl border border-[#E7E2D8] bg-white p-3">
    <div className="flex items-center gap-3">
      <div className="w-11 shrink-0"><F06ProductImage compactFallback id={batch.productId} name={name} imageUrl={imageUrl}/></div>
      <div className="min-w-0"><h3 className="break-words text-sm font-semibold text-[#243B30]">{name}</h3>
        <p className="mt-0.5 text-xs text-[#6D7974]">Batch #{batch.batchId} &middot; <strong className="font-semibold text-[#243B30]">{quantityLabel(batch.remainingQuantity,"unit")}</strong> remaining</p>
      </div>
    </div>
    <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E7E2D8] pt-2.5">
      <div><dt className="text-xs text-[#6D7974]">Push Day</dt><dd className={"text-base font-semibold "+(push !== null && push <= 0 ? "text-amber-800" : "text-[#243B30]")}>{pushStatus}</dd>{push !== null && <dd className="text-xs tabular-nums text-[#6D7974]">{formatDate(batch.pushDay)}</dd>}</div>
      <div><dt className="text-xs text-[#6D7974]">Expiry date</dt><dd className={"text-base font-semibold "+(days === null ? "text-[#6D7974]" : days < 0 ? "text-red-800" : days <= 3 ? "text-amber-800" : "text-[#243B30]")}>{expiryLabel(batch.expiryDate,data.asOfDate)}</dd>{days !== null && <dd className="text-xs tabular-nums text-[#6D7974]">{formatDate(batch.expiryDate)}</dd>}</div>
    </dl>
  </li>;
}
export function F06SellingPriority({ids,names={}}:{ids:number[];names?:Record<number,string>}){
  const {context,products}=useProductExpiry(ids);
  return <F06SellingPriorityContent ids={ids} names={names} products={products} refresh={()=>void context?.workflow.refresh()}/>;
}
export function F06SellingPriorityContent({ids,names={},products,refresh}:{ids:number[];names?:Record<number,string>;products:ProductExpiryById;refresh:()=>void}){
  const affected = ids.flatMap(id => {
    const entry = products[id];
    if (entry?.status !== 'ready') return [];
    const batches = confirmedProductBatches(entry);
    return batches.length ? [{ id, data: entry.data, batches }] : [];
  });
  if(!affected.length)return null;
  return <section aria-label="Selling Priority" className="rounded-xl border border-amber-200 bg-amber-50/60 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-semibold text-amber-950">Selling Priority</h3><button type="button" className={miningButton} onClick={refresh}><RefreshCw aria-hidden="true" className="mr-1.5 h-3.5 w-3.5"/>Refresh priority</button></div><p className="mt-2 text-xs leading-5 text-amber-900">Current due batches, separate from the saved purchase evidence. Consider prioritizing this recommendation if it is suitable for your store.</p><ul className="mt-3 space-y-3">{affected.map(({ id, data, batches }) => <li key={id} className="min-w-0"><h4 className="break-words text-sm font-semibold">{names[id]??'Product #'+id}</h4><ul className="mt-1 space-y-1 text-xs leading-5">{batches.map(batch=><li key={batch.batchId}>Batch #{batch.batchId}: {expiryLabel(batch.expiryDate,data.asOfDate)}; {quantityLabel(batch.remainingQuantity,'unit')} remaining.</li>)}</ul>{data.totalElements>data.items.length&&<p className="mt-1 text-xs text-[#6D7974]">Showing {data.items.length} of {data.totalElements.toLocaleString('en-US')} due batches. Open Expiry Alerts from the page to view all batches.</p>}<p className="mt-1 text-[11px] text-[#6D7974]">Checked {miningDate(data.checkedAt)}</p></li>)}</ul></section>;
}
