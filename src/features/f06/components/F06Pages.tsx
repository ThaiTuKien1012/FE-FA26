import { ChevronLeft, ChevronRight } from 'lucide-react';
import { paginationItems, paginationRange } from '../../store/f02.tables';
const pageButton='inline-flex h-9 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-[#DDE5DE] bg-white px-2.5 text-xs font-medium text-[#356B54] transition-colors hover:enabled:bg-[#E7F2E9] active:enabled:bg-[#D1E3D5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#356B54] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40';
export function F06Pages({ data, label, busy = false, onPage }: { data: {page:number;pageSize:number;totalElements:number;items:unknown[]}; label:string; busy?:boolean; onPage:(page:number)=>void }) {
  const pages=Math.ceil(data.totalElements/data.pageSize);
  if(pages<=1)return null;
  const range=paginationRange(data.page,data.totalElements,data.items.length,data.pageSize);
  return <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] pt-4"><span className="text-xs leading-5 text-[#6D7974]">Showing <strong className="font-semibold text-[#243B30]">{range.from}&ndash;{range.to}</strong> of <strong className="font-semibold text-[#243B30]">{data.totalElements.toLocaleString('en-GB')}</strong> {label}</span><nav aria-label={label==='recommendations'?'Recommendation pages':label+' pages'} className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
    <button type="button" className={pageButton} disabled={busy||data.page===0} onClick={()=>onPage(data.page-1)}><ChevronLeft aria-hidden="true" className="h-4 w-4"/>Previous</button>
    {paginationItems(data.page,pages).map((item,index)=>item==='ellipsis'?<span key={'gap'+index} className="px-1 text-xs text-[#6D7974]" aria-hidden="true">&hellip;</span>:<button type="button" key={item} className={pageButton+' min-w-9 aria-[current=page]:border-[#1E3A2F] aria-[current=page]:bg-[#1E3A2F] aria-[current=page]:text-white aria-[current=page]:hover:enabled:bg-[#2B5141]'} aria-label={'Go to page '+(item+1)} aria-current={item===data.page?'page':undefined} disabled={busy} onClick={()=>onPage(item)}>{item+1}</button>)}
    <span className="sr-only">Page {data.page+1} of {pages}</span><button type="button" className={pageButton} disabled={busy||data.page+1>=pages} onClick={()=>onPage(data.page+1)}>Next<ChevronRight aria-hidden="true" className="h-4 w-4"/></button>
  </nav></div>;
}
