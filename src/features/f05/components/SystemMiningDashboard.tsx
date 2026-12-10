import { AlertCircle, ArrowRight, ChartNoAxesCombined, CircleCheck, Clock, Cpu, RefreshCw, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { authService } from '../../../services/authService';
import { algorithmName, formatMiningNumber, formatThreshold, miningButton, miningDate, miningErrorMessage } from '../f05.display';
import type { MiningReader } from '../f05.reader';
import type { MiningConfiguration, Page, RequestView } from '../f05.types';
import { SystemHistoryList } from './SystemHistoryList';
const iconBox = 'inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF5F0] text-[#356B54]';
const action = miningButton + ' inline-flex min-h-11 items-center justify-center gap-2';

interface Props {
  config:MiningConfiguration|null; loading:boolean; error:string; reader:MiningReader|null; storeSelector?:ReactNode; onHistory?:()=>void;
  onRefresh:()=>void; onConfigure:()=>void; onRequest:(id:number)=>void;
}
export function SystemMiningDashboard({config,loading,error,reader,storeSelector,onHistory,onRefresh,onConfigure,onRequest}:Props){
  const [revision,setRevision]=useState(0);const token=(authService.getSessionId() || authService.getToken());
  const scope=reader?.scopeKey??'none';
  const [result,setResult]=useState<{scope:string;revision:number;token:string|null;data?:Page<RequestView>;error?:string}|null>(null);
  const current=result?.scope===scope&&result.revision===revision&&result.token===token?result:null;
  useEffect(()=>{
    if(!reader)return;
    const c=new AbortController();
    void reader.listRequests(0,5,c.signal).then(data=>{
      if(!c.signal.aborted&&(authService.getSessionId() || authService.getToken())===token)setResult({scope,revision,token,data});
    }).catch(e=>{if(!c.signal.aborted)setResult({scope,revision,token,error:miningErrorMessage(e)});});
    return()=>c.abort();
  },[reader,scope,revision,token]);
  const status = loading ? 'Loading...' : !config ? 'Unavailable' : config.version === 0 ? 'Not Configured' : 'Configured';
  const StatusIcon = loading ? Clock : config && config.version > 0 ? CircleCheck : AlertCircle;
  const metrics = [
    { label: 'Algorithm', icon: Cpu, value: loading ? 'Loading...' : config ? algorithmName(config.algorithm) : 'Unavailable' },
    { label: 'Minimum Utility', icon: ChartNoAxesCombined, value: loading ? 'Loading...' : !config ? 'Unavailable' : config.minUtilValue === null ? 'Not configured' : formatThreshold(config.minUtilValue, config.minUtilMode!) },
    { label: 'Configuration Status', icon: StatusIcon, value: status, tone: config?.version === 0 && !loading ? 'text-amber-800' : status === 'Configured' ? 'text-[#356B54]' : 'text-[#6D7974]' },
  ];
  const recentCount = current?.data?.items.length ?? 0;
  const refresh = () => { onRefresh(); setRevision(value => value + 1); };

  return <div className="min-w-0 space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#191C1B] sm:text-3xl">Mining Overview</h1>
        <p className="mt-2 text-base text-[#6D7974]">Monitor mining configuration and analysis activity across stores.</p>
      </div>
      <button type="button" className={action} disabled={loading} onClick={refresh}><RefreshCw size={16} aria-hidden="true" />Refresh</button>
    </header>
    <section aria-labelledby="dashboard-global-config" className="rounded-2xl border border-[#E7E2D8] bg-white p-4 sm:p-5">
      <header className="flex items-start gap-3">
        <span className={iconBox}><Settings size={18} aria-hidden="true" /></span>
        <div><h2 id="dashboard-global-config" className="text-lg font-semibold">Current Mining Configuration</h2>
          <p className="mt-1 text-sm text-[#6D7974]">Global settings applied to all stores.</p></div>
      </header>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <dl aria-busy={loading} className="mt-4 grid gap-3 lg:grid-cols-3">
        {metrics.map(({label,icon:Icon,value,tone}) => <div key={label} className="min-w-0 rounded-xl bg-[#F1F5F2] p-4">
          <dt className="flex items-center gap-2 text-sm font-medium text-[#6D7974]"><Icon size={16} aria-hidden="true" className="shrink-0" />{label}</dt>
          <dd className={'mt-2 break-words font-semibold ' + (tone ?? 'text-[#1E3A2F]')}>{value}</dd>
        </div>)}
      </dl>
      {!loading && config?.version === 0 && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Mining settings haven't been configured yet. Configure the minimum utility to allow stores to start new analyses.</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] pt-4">
        <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#6D7974]">
          <div><dt className="text-xs">Configuration Version</dt><dd>{loading ? 'Loading...' : config ? formatMiningNumber(config.version) : 'Unavailable'}</dd></div>
          <div><dt className="text-xs">Last Updated</dt><dd>{loading ? 'Loading...' : config?.changedAt ? miningDate(config.changedAt, false) : 'Unavailable'}</dd></div>
        </dl>
        <button type="button" className={action} onClick={onConfigure}>Manage Settings<ArrowRight size={16} aria-hidden="true" /></button>
      </div>
    </section>
    {storeSelector}
    <section aria-labelledby="recent-mining-title" className="overflow-hidden rounded-2xl border border-[#E7E2D8] bg-white">
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 sm:px-6 sm:py-5">
        <div><h2 id="recent-mining-title" className="text-lg font-semibold">Recent Analyses</h2>
          {recentCount > 0 && <p className="mt-1 break-words text-sm text-[#6D7974]">{recentCount === 1 ? "Showing the most recent analysis." : "Showing the " + recentCount + " most recent analyses."}</p>}</div>
        <button type="button" className={action} disabled={!reader} onClick={onHistory}>View All History<ArrowRight size={16} aria-hidden="true" /></button>
      </header>
      {!reader ? <p className="px-4 pb-5 text-sm text-[#6D7974]">Choose a store to see its recent analyses.</p> :
        !current ? <p role="status" className="px-4 pb-5 text-sm text-[#6D7974]">Loading recent analyses...</p> :
        current.error ? <div role="alert" className="mx-4 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-800"><p>{current.error}</p><button type="button" className={action} onClick={()=>setRevision(value=>value+1)}>Retry Analyses</button></div> :
        current.data && (current.data.items.length === 0 ? <p className="px-4 pb-5 text-sm text-[#6D7974]">No analyses have been recorded for this store yet.</p> : <SystemHistoryList context="recent" items={current.data.items} selectedId={null} onSelect={onRequest} />)}
    </section>
  </div>;
}
