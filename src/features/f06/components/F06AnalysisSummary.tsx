import type {RequestView,RunView} from '../../f05/f05.types';
import {miningButton,miningDate,formatMiningNumber} from '../../f05/f05.display';
import {formatDateRange} from '../../../utils/dateTime';
import {BarChart3,CalendarDays,RefreshCw,ArrowRight,Layers} from 'lucide-react';
import type {LayoutReadiness} from '../f06.browse';

function layoutStatus(readiness: LayoutReadiness | undefined, readyTotal: number | undefined, generationAttempted: boolean) {
 switch (readiness) {
  case 'no-recommendations': return { description: generationAttempted ? 'No recommendations were generated for this analysis.' : 'Generate recommendations to get started.' };
  case 'approval-needed': return { badge: 'Awaiting approval', description: 'Review and approve recommendations to start designing your layout.' };
  case 'all-rejected': return { badge: 'All rejected', description: 'All recommendations for this analysis were rejected.' };
  case 'availability-needed': return { badge: 'Availability required', description: 'Approved recommendations are not currently ready for layout design. Check product availability.' };
  case 'ready': return { badge: 'Ready', description: `${formatMiningNumber(readyTotal ?? null)} approved recommendation${readyTotal===1?'':'s'} ready for layout design.` };
  case 'error': return { description: 'Unable to verify layout readiness' };
  default: return { description: 'Checking layout readiness...' };
 }
}

export const analysisTimestamp=(value:string|null)=>!value||Number.isNaN(Date.parse(value))?'Not recorded':miningDate(value,false);
export function AnalysisTime({value}:{value:string|null}){
 const display=analysisTimestamp(value);
 if(display==='Not recorded')return <span>Not recorded</span>;
 const [date,time]=display.split(' ');
 return <time dateTime={value!}><span className="block">{date}</span>{' '}<span className="block text-xs font-normal text-[#6D7974]">{time}</span></time>;
}

export function F06AnalysisSummary({request,run,onChange,layoutHref,layoutReadiness,readyTotal,generationAttempted=false,onRetryLayout,disabled=false,compact=false}:{request:RequestView;run:RunView;onChange?:()=>void;layoutHref?:string;layoutReadiness?:LayoutReadiness;readyTotal?:number;generationAttempted?:boolean;onRetryLayout?:()=>void;disabled?:boolean;compact?:boolean}){
 const period=formatDateRange(request.snapshot.rangeStart,request.snapshot.rangeEnd),count=run.patternCount===null?'Not recorded':formatMiningNumber(run.patternCount);
 const layout = layoutStatus(layoutReadiness, readyTotal, generationAttempted);
 const canOpenLayout = layoutReadiness === 'ready' && readyTotal !== undefined && readyTotal > 0 && !disabled;
 if(compact)return <section data-selected-run={run.runId} data-selected-snapshot={run.snapshotId} aria-label="Selected analysis" className="rounded-xl border border-[#E7E2D8] bg-[#FAF8F5] p-3 text-xs">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold text-[#243B30]">Analysis #{request.requestId}</h3><span className="font-medium text-[#356B54]">Completed</span></div>
  <p className="mt-2 text-[#53665B]">Sales period: {period}</p><div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[#6D7974]"><p>Completed on: {analysisTimestamp(run.completedAt)}</p><p>Product combinations found: <strong className="text-[#243B30]">{count}</strong></p></div>
 </section>;
 return <section data-selected-run={run.runId} data-selected-snapshot={run.snapshotId} aria-label="Selected analysis" className="min-w-0 overflow-hidden rounded-2xl border border-[#D4E0D6]">
  <header className="flex flex-wrap items-center justify-between gap-3 bg-[#365E4B] px-4 py-3 text-white sm:px-5"><div className="flex min-w-0 items-center gap-3"><BarChart3 aria-hidden="true" className="h-5 w-5 shrink-0 rounded bg-white/10 text-white"/><div><p className="text-[10px] font-semibold tracking-widest text-[#D6E6DB]">SELECTED ANALYSIS</p><h3 className="text-lg font-semibold">Analysis #{request.requestId}</h3></div></div>{onChange&&<button type="button" className={miningButton.replace('border-[#E7E2D8]','border-[#C5D7C9]')+' inline-flex shrink-0 items-center gap-2'} disabled={disabled} onClick={onChange}><RefreshCw aria-hidden="true" className="h-4 w-4"/>Change Analysis</button>}</header>
  <div className="space-y-4 bg-white p-4 sm:p-5"><dl className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2"><div className="min-w-0 rounded-xl bg-[#F1F5F2] p-3"><dt className="flex items-center gap-2 text-xs text-[#6D7974]"><CalendarDays aria-hidden="true" className="h-4 w-4 shrink-0"/>Sales period</dt><dd className="mt-2 break-words text-base font-semibold text-[#243B30]">{period}</dd></div><div className="min-w-0 rounded-xl bg-[#F1F5F2] p-3"><dt className="flex items-center gap-2 text-xs text-[#6D7974]"><Layers aria-hidden="true" className="h-4 w-4 shrink-0"/>Product combinations</dt><dd className="mt-2 break-words text-xl font-semibold text-[#243B30]">{count}</dd></div></dl>
  {layoutHref&&<div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D4E0D6] pt-4">
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2"><h4 className="text-sm font-semibold text-[#243B30]">Layout Design</h4>{layout.badge&&<span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${layoutReadiness==='ready'?'bg-[#EDF5F0] text-[#356B54]':'bg-[#FAF4E7] text-[#805614]'}`}>{layout.badge}</span>}</div>
      <p aria-live="polite" className="mt-1 text-xs text-[#6D7974]">{layout.description}</p>
      {layoutReadiness==='error'&&<button type="button" className={miningButton+' mt-2'} onClick={onRetryLayout} disabled={disabled}>Retry layout readiness</button>}
    </div>
    <button type="button" data-layout-href={layoutHref} disabled={!canOpenLayout}
      onClick={()=>{window.history.pushState({screen:'f07-f08-workspace'},'',layoutHref);window.dispatchEvent(new PopStateEvent('popstate'));window.scrollTo(0,0);}}
      className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-lg border border-transparent bg-[#1E3A2F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#356B54] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:cursor-not-allowed disabled:border-[#E2E7E3] disabled:bg-[#F1F3F1] disabled:text-[#6D7974]">
      Open layout design{canOpenLayout&&<ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0"/>}
    </button>
  </div>}
  </div>
 </section>;
}
