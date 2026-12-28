import {SummaryStatContent,summaryStatCardClass} from '../../components/common/SummaryStatContent';
import {CircleCheck, CircleMinus, Store} from 'lucide-react';
import {industries, type StoreStatus, type StoreView} from './storeManagement.api';

export const storeIndustry = (store: Pick<StoreView, 'industry'>) => store.industry ? industries[store.industry] : 'Not available';

export const directoryAction = 'inline-flex h-9 min-w-[96px] items-center justify-center whitespace-nowrap rounded-lg border border-[#D5E0D3] bg-white px-3.5 text-sm font-semibold text-[#365D3E] transition-colors hover:border-[#AFC5AE] hover:bg-[#EDF5E9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54]';
export const directoryRefresh = 'inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#DDE4DC] bg-white px-3 text-sm font-medium text-[#365543] transition-colors hover:border-[#BDCEC1] hover:bg-[#F3F7F3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54]';
export const directoryInput = 'h-11 w-full rounded-xl border border-[#DDE4DC] bg-[#FCFDFB] text-sm text-[#191C1B] outline-none transition placeholder:text-[#8A968E] focus:border-[#689477] focus:bg-white focus:ring-2 focus:ring-[#356B54]/10';
export const directoryPageButton = 'inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-[#DFE5D9] bg-white px-3 font-medium text-[#536A4C] transition-colors hover:bg-[#F0F5EB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:cursor-not-allowed disabled:text-[#B3BCAE]';

const metrics = [
  {status:'ALL', label:'Total Stores', description:'All registered stores', Icon:Store, tone:'total'},
  {status:'ACTIVE', label:'Active Stores', description:'Stores currently operating', Icon:CircleCheck, tone:'active'},
  {status:'INACTIVE', label:'Inactive Stores', description:'Stores currently disabled', Icon:CircleMinus, tone:'inactive'},
] as const;

export function StoreOverview({counts, loading, status, onStatus}:{
  counts:Partial<Record<StoreStatus|'ALL', number>>;
  loading:boolean;
  status:StoreStatus|'ALL';
  onStatus:(status:StoreStatus|'ALL')=>void;
}) {
  return <section aria-label="Store overview" data-store-overview>
    <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {metrics.map(metric => <button key={metric.status} type="button" data-store-metric={metric.status}
        aria-pressed={status===metric.status} onClick={()=>onStatus(metric.status)}
        className={summaryStatCardClass+' text-left transition-colors hover:border-x-[#BDCEC1] hover:border-b-[#BDCEC1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54]'}>
        <SummaryStatContent tone={metric.tone} icon={metric.Icon} description={metric.description}
          title={metric.label}
          value={<span data-store-value>
          {counts[metric.status]===undefined ? loading?'…':'Unavailable' : counts[metric.status]!.toLocaleString('en-US')}
        </span>} />
      </button>)}
    </div>
  </section>;
}

export function StoreDirectoryContact({store}:{store:Pick<StoreView,'address'|'phone'>}) {
  return <div data-store-contact className="space-y-1 break-words text-sm leading-5">
    <p><span className="text-[#6D7974]">Address: </span>{store.address||'Not set'}</p>
    <p><span className="text-[#6D7974]">Phone: </span>{store.phone||'Not set'}</p>
  </div>;
}
