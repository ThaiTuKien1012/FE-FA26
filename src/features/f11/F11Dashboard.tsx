import { authService } from '../../services/authService';
import { OverviewKpi, OverviewRange, RevenueOverview, SalesKpis, TopSellingProducts, type SalesForPeriod } from './OverviewAnalytics';
import { getPathForScreen } from '../../utils/navigationRouter';
import { RefreshCw } from 'lucide-react';
import { isMerchandiser, merchandiserError, merchandiserCopy } from '../../utils/merchandiserCopy';
import { NoTransactionDataOr } from '../guidance/NoTransactionDataPanel';
import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { f07f08Api, type CampaignView } from '../f07f08/f07f08.api';
import { comparisonLabel } from '../f07f08/f08.simulation';
import { AppDatePicker } from '../../components/common/AppDatePicker';
import { f11Api } from './f11.api';
import { defaultPeriod, dashboardError, formatCount, formatScore, periodError, shiftDate } from './f11.model';
import { BundleActivity } from './BundleActivity';
import type { AdditionFilter, BundleAdditions } from './f11.types';
import '../f07f08/components/F07Workspace.css';
import './f11.css';

const RefreshContext=createContext<{revision:number;register:()=>()=>void}|null>(null);
function useResource<T>(load: (signal: AbortSignal) => Promise<T>, enabled = true, refreshWithDashboard = true) {
  const refresh=useContext(RefreshContext);
  const revision = refreshWithDashboard ? refresh?.revision : undefined;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ loader?: typeof load; data?: T; error?: unknown; loading: boolean }>({ loading: true });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const finish=refresh?.register()||(()=>{});
    setState(previous=>previous.loader===load?{...previous,error:undefined,loading:true}:{loader:load,loading:true});
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ loader: load, data, loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ loader: load, error, loading: false });
    }).finally(finish);
    return () => {controller.abort();finish();};
  }, [load, attempt, enabled, revision, refresh?.register]);
  // Hide previous selections immediately, before the effect starts the next request.
  const current = state.loader === load ? state : { loading: true, data: undefined, error: undefined };
  return { ...current, retry: () => setAttempt(value => value + 1) };
}
function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="f11-error" role="alert"><p>{isMerchandiser() ? merchandiserError(error, dashboardError(error)) : dashboardError(error)}</p><button className="f11-button" onClick={retry}>Retry loading</button></div>;
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="f11-panel" aria-label={title}><h2>{title}</h2>{children}</section>;
}
function SnapshotPanel() {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [snapshotInput, setSnapshotInput] = useState('');
  const [snapshotId, setSnapshotId] = useState<number>();
  const [missingSnapshot, setMissingSnapshot] = useState(false);
  const resource = useResource(useCallback((signal: AbortSignal) => f11Api.snapshots(page, size, signal, snapshotId), [page, size, snapshotId]));
  const reset = () => { setSnapshotInput(''); setSnapshotId(undefined); setPage(0); setMissingSnapshot(false); };
  useEffect(() => {
    if ((resource.error as { status?: number })?.status === 404 && snapshotId !== undefined) {
      setSnapshotInput(''); setSnapshotId(undefined); setPage(0); setMissingSnapshot(true);
    }
  }, [resource.error, snapshotId]);
  return <Panel title="Utility Analysis">
    <p className="f11-muted">Completed snapshots, newest first. Frozen weighted utility is a priority score, not revenue or profit.</p>
    <form className="f11-snapshot-filter" onSubmit={event => { event.preventDefault(); setPage(0); setMissingSnapshot(false); setSnapshotId(snapshotInput ? Number(snapshotInput) : undefined); }}>
      <label className="f11-field">Snapshot ID (optional)<input type="number" min="1" max="2147483647" step="1" value={snapshotInput} onChange={event => setSnapshotInput(event.target.value)} placeholder="All Completed snapshots" /></label>
      <button className="f11-button f11-primary" disabled={resource.loading}>Find snapshot</button>
      <button className="f11-button" type="button" onClick={reset}>Clear snapshot filter</button>
    </form>
    {missingSnapshot && <p role="status">The selected snapshot was not found. The Store snapshot list has been refreshed.</p>}
    <label className="f11-field">Snapshots per page<select value={size} onChange={event => { setSize(Number(event.target.value)); setPage(0); }}>{[20, 50, 100].map(value => <option key={value}>{value}</option>)}</select></label>
    {resource.loading && <p role="status">Loading snapshots…</p>}
    {!!resource.error && <Failure error={resource.error} retry={() => { if ((resource.error as { status?: number }).status === 404 && snapshotId !== undefined) reset(); else resource.retry(); }} />}
    {resource.data && <>
      {resource.data.items.length === 0 ? (snapshotId === undefined && page === 0 ? <NoTransactionDataOr><p role="status">No Completed snapshots on this page.</p></NoTransactionDataOr> : <p role="status">No Completed snapshots on this page.</p>) : <div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Snapshot utility table"><table className="f11-table"><thead><tr><th scope="col">Snapshot</th><th scope="col">Window</th><th scope="col">Analysis date</th><th scope="col">Weighted utility</th></tr></thead><tbody>{resource.data.items.map(item => <tr key={item.snapshotId}><th scope="row">#{item.snapshotId}</th><td>{item.rangeStart} – {item.rangeEnd}</td><td>{item.analysisDate}</td><td>{formatScore(item.totalWeightedUtility)}</td></tr>)}</tbody></table></div>}
    </>}
    <div className="f11-actions f11-pagination"><button className="f11-button" disabled={page === 0 || resource.loading} onClick={() => setPage(value => value - 1)}>Previous page</button><span>Page {page + 1}{resource.data && ` · ${resource.data.totalElements} snapshots`}</span><button className="f11-button" disabled={!resource.data || resource.loading || (page + 1) * size >= resource.data.totalElements} onClick={() => setPage(value => value + 1)}>Next page</button></div>
  </Panel>;
}
type Resource<T> = ReturnType<typeof useResource<T>>;
type CampaignResource = ReturnType<typeof useResource<{ items: CampaignView[] }>>;
function CampaignPicker({ campaigns, value, onChange, optional = false, label }: { campaigns: CampaignResource; value: string; onChange: (value: string) => void; optional?: boolean; label: string }) {
  return <>
    <label className="f11-field">{label}<select value={value} onChange={event => onChange(event.target.value)} disabled={campaigns.loading || !!campaigns.error}><option value="">{optional ? 'All Store campaigns' : 'Select a campaign'}</option>{campaigns.data?.items.map(item => <option value={item.campaignId} key={item.campaignId}>{item.name} · {item.status}</option>)}</select></label>
    {campaigns.loading && <p role="status">Loading Store campaigns…</p>}
    {!!campaigns.error && <Failure error={campaigns.error} retry={campaigns.retry} />}
    {campaigns.data?.items.length === 0 && <p>No Store campaigns yet.</p>}
  </>;
}
function AdditionsPanel({ campaigns, defaults }: { campaigns: CampaignResource; defaults: Resource<BundleAdditions> }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const [dateReset, setDateReset] = useState(0);
  const [campaign, setCampaign] = useState('');
  const [filter, setFilter] = useState<AdditionFilter>({});
  const filtered = Boolean(filter.from || filter.campaignId);
  const custom = useResource(useCallback((signal: AbortSignal) => f11Api.additions(filter, signal), [filter]), filtered);
  const resource = filtered ? custom : defaults;
  const validation = periodError(period.from, period.to);
  useEffect(() => {
    if ((resource.error as { status?: number })?.status === 404 && filter.campaignId !== undefined) {
      setCampaign('');
      campaigns.retry();
    }
  // Only react to the failed request, not to campaign list refreshes.
  }, [resource.error]);
  return <Panel title="Bundle Activity">
    <p className="f11-muted">Successful bundle actions and Product units actually added. Dates use Asia/Ho_Chi_Minh.</p>
    <form onSubmit={event => { event.preventDefault(); if (!validation) setFilter({ ...period, ...(campaign ? { campaignId: Number(campaign) } : {}) }); }}>
      <div className="f11-filters"><label className="f11-field">From<AppDatePicker aria-label="From" resetKey={dateReset} required value={period.from} min={shiftDate(period.to, -89)} max={period.to} onChange={from => setPeriod({ ...period, from })} /></label><label className="f11-field">To<AppDatePicker aria-label="To" resetKey={dateReset} required value={period.to} min={period.from} max={shiftDate(period.from, 89)} onChange={to => setPeriod({ ...period, to })} /></label><CampaignPicker campaigns={campaigns} value={campaign} onChange={setCampaign} optional label="Campaign filter (all statuses)" /></div>
      {validation && <p role="alert" className="f11-error">{validation}</p>}
      <div className="f11-actions"><button className="f11-button f11-primary" disabled={!!validation}>Apply filters</button><button type="button" className="f11-button" onClick={() => { setPeriod(defaultPeriod()); setDateReset(value => value + 1); setCampaign(''); setFilter({}); }}>Reset to last 30 days</button></div>
    </form>
    {resource.loading && <p role="status">Loading bundle activity…</p>}
    {!!resource.error && <Failure error={resource.error} retry={() => { if ((resource.error as { status?: number }).status === 404) setFilter({ ...period }); else resource.retry(); }} />}
    {resource.data && <BundleActivity data={resource.data} />}
  </Panel>;
}
function ReportSelection({ campaignId, onMissing }: { campaignId: number; onMissing: () => void }) {
  const [reportId, setReportId] = useState('');
  const [missingReport, setMissingReport] = useState(false);
  const reports = useResource(useCallback((signal: AbortSignal) => f07f08Api.reports(campaignId, signal), [campaignId]));
  useEffect(() => { if ((reports.error as { status?: number })?.status === 404) onMissing(); }, [reports.error]);
  return <>
    {reports.loading && <p role="status">Loading saved reports…</p>}
    {!!reports.error && <Failure error={reports.error} retry={reports.retry} />}
    {missingReport && <p role="alert">The selected report was not found. Select another saved report.</p>}
    {reports.data && <>
      {reports.data.items.length === 0 ? <p role="status">No saved simulation reports for this campaign.</p> : <label className="f11-field">Simulation report<select value={reportId} onChange={event => { setReportId(event.target.value); setMissingReport(false); }}><option value="">Select a saved report</option>{reports.data.items.map(report => <option key={report.reportId} value={report.reportId}>#{report.reportId} · {report.rangeStart} – {report.rangeEnd}</option>)}</select></label>}
      {reportId && <ReportDetail key={reportId} id={Number(reportId)} onMissing={() => { setReportId(''); setMissingReport(true); reports.retry(); }} />}
    </>}
  </>;
}
function ReportDetail({ id, onMissing }: { id: number; onMissing: () => void }) {
  const report = useResource(useCallback((signal: AbortSignal) => f11Api.report(id, signal), [id]));
  useEffect(() => { if ((report.error as { status?: number })?.status === 404) onMissing(); }, [report.error]);
  const percent = (value?: number | null) => value == null ? 'N/A' : new Intl.NumberFormat('en-GB', {style:'percent', maximumFractionDigits:2}).format(value);
  return <>
    {report.loading && <p role="status">Loading report…</p>}
    {!!report.error && <Failure error={report.error} retry={report.retry} />}
    {report.data && <>
      <p>Simulation period: {report.data.rangeStart} – {report.data.rangeEnd}</p>
      <p>Transactions used for evaluation: {formatCount(report.data.evaluationCount)}</p>
      {report.data.assumptions.nExceedsBaseline === true && <p role="status" className="f11-warning">{comparisonLabel(report.data)}</p>}
      <div className="f11-comparison">{report.data.layouts.map(layout => <div key={layout.layoutId}>
        <h3>Layout {layout.role} <small>· revision {layout.layoutVersion}</small></h3>
        <dl>{[
          ['Hit rate', layout.hitRate?.rate],
          ['Bundle conversion', layout.bundleConversion?.rate],
          ['Captured utility', layout.capturedUtility?.rate],
          ['Priority coverage', layout.priorityCoverage],
        ].map(([label, value]) => <div key={String(label)}><dt>{label}</dt><dd>{percent(value as number | null)}</dd></div>)}</dl>
      </div>)}</div>
      <p className="f11-muted">N/A means the metric is unavailable or has no denominator. Simulation uses historical evaluation transactions.</p>
    </>}
  </>;
}
function ReportsPanel({ campaigns, campaign, setCampaign }: { campaigns: CampaignResource; campaign: string; setCampaign: (value: string) => void }) {
  const [missing, setMissing] = useState(false);
  return <Panel title="Layout Comparison">
    <p className="f11-simulation-label">Simulated results</p>
    <p className="f11-muted">{merchandiserCopy('Saved offline replay results. These are simulated metrics, not live customer conversion or revenue.', 'Saved simulation results. These metrics estimate layout performance; they are not actual customer purchases or revenue.')}</p>
    <CampaignPicker campaigns={campaigns} value={campaign} onChange={value => { setCampaign(value); setMissing(false); }} label="Report campaign" />
    {missing && <p role="alert">The selected campaign was not found. The Store campaign list has been refreshed.</p>}
    {campaign && <ReportSelection key={campaign} campaignId={Number(campaign)} onMissing={() => { setCampaign(''); setMissing(true); campaigns.retry(); }} />}
  </Panel>;
}
const tabs = ['Overview', 'Utility Analysis', 'Bundle Activity', 'Campaign Performance'] as const;
type Tab = typeof tabs[number];
const tabId = (tab: Tab) => 'f11-' + tabs.indexOf(tab);

function CurrentCampaign({ onOpen }: { onOpen: (id: number) => void }) {
  const resource = useResource(useCallback((signal: AbortSignal) => f07f08Api.activeLayout(signal), []));
  const active = resource.data?.campaign;
  const campaign = active?.status === 'ACTIVE' ? active : null;
  const deployed = campaign?.activatedAt ? Date.parse(campaign.activatedAt) : NaN;
  const layout = campaign && resource.data?.layout;
  const appliedRole = layout && layout.campaignId === campaign.campaignId ? layout.role : null;
  return <Panel title="Current Campaign">
    {resource.loading && <p role="status">Loading current campaign…</p>}
    {!!resource.error && <Failure error={resource.error} retry={resource.retry} />}
    {resource.data && (!campaign ? <p>No active campaign.</p> : <>
      <div className="f11-current-title"><h3>{campaign.name}</h3><span>Active</span></div>
      <p className="f11-muted">{Number.isFinite(deployed) ? 'Deployed ' + new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
      }).format(deployed) + ' · Store local time' : 'Deployment time unavailable'}</p>
      {(appliedRole === 'A' || appliedRole === 'B') && <p>Applied Layout {appliedRole}</p>}
      <dl className="f11-campaign-metrics"><div><dt>Revenue During Campaign</dt><dd>—</dd></div><div><dt>Paid Orders During Campaign</dt><dd>—</dd></div></dl>
      <p className="f11-muted">Campaign sales data are not available yet.</p>
      <button type="button" className="f11-button" onClick={() => onOpen(campaign.campaignId)}>View campaign</button>
    </>)}
  </Panel>;
}

function InventoryPriorities({ push }: { push: Resource<Awaited<ReturnType<typeof f11Api.dueBatches>>> }) {
  const dueItems = push.data?.items;
  const names = useResource(useCallback((signal: AbortSignal) =>
    f11Api.productNames(dueItems?.map(row => row.productId) ?? [], signal), [dueItems]), !!dueItems?.length, false);
  return <Panel title="Inventory Priorities">
    {push.loading && <p role="status">Loading batches to prioritize…</p>}
    {!!push.error && <Failure error={push.error} retry={push.retry} />}
    {push.data && <>
      <p>{formatCount(push.data.totalElements)} batches to prioritize · {push.data.asOfDate}</p>
      {push.data.totalElements === 0 && <p>No batches to prioritize.</p>}
      {!!dueItems?.length && <div className="f11-table-scroll" role="region" aria-label="Priority batches" tabIndex={0}>
        <table className="f11-table"><thead><tr><th scope="col">Product</th><th scope="col">Push Day</th><th scope="col">Expiry date</th><th scope="col">Remaining</th></tr></thead>
          <tbody>{dueItems.map(row => <tr key={row.batchId}>
            <th scope="row">{names.data?.get(row.productId) ?? (names.loading ? 'Loading name…' : 'Product name unavailable')}</th>
            <td>{row.pushDay}</td><td>{row.expiryDate ?? '—'}</td><td>{formatCount(row.remainingQuantity)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {authService.isScreenAllowed(authService.getCurrentUser(), 'store-batches') &&
        <a className="f11-button" href={getPathForScreen('store-batches')}>View inventory batches</a>}
    </>}
  </Panel>;
}

function Overview({ onCampaign, salesForPeriod }: { onCampaign: (id: number) => void; salesForPeriod?: SalesForPeriod }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const sales = salesForPeriod?.(period) ?? { status: 'unavailable' };
  const push = useResource(useCallback((signal: AbortSignal) => f11Api.dueBatches(signal), []));
  return <div className="f11-overview">
    <OverviewRange onChange={setPeriod} />
    <div className="f11-kpis">
      <SalesKpis sales={sales} />
      <OverviewKpi title="Batches to Prioritize" value={push.data && formatCount(push.data.totalElements)}
        help="Sellable batches that have reached their Push Day. Push Day is separate from the expiry date." />
    </div>
    {sales.status === 'unavailable' && <p className="f11-muted f11-analytics-notice">Sales and engagement data are not available yet.</p>}
    <div className="f11-overview-grid">
      <RevenueOverview sales={sales} />
      <CurrentCampaign onOpen={onCampaign} />
      <TopSellingProducts sales={sales} />
      <InventoryPriorities push={push} />
    </div>
  </div>;
}
function DashboardContent({refreshing,onRefresh,salesForPeriod}:{refreshing:boolean;onRefresh:()=>void;salesForPeriod?:SalesForPeriod}) {
  const [tab, setTab] = useState<Tab>('Overview');
  const [reportCampaign, setReportCampaign] = useState('');
  const [visited, setVisited] = useState<Tab[]>(['Overview']);
  const campaigns = useResource(useCallback((signal: AbortSignal) => f07f08Api.campaigns(signal), []));
  const defaults = useResource(useCallback((signal: AbortSignal) => f11Api.additions({}, signal), []), visited.includes('Bundle Activity'));
  const activate = (next: Tab) => {
    setTab(next);
    setVisited(previous => previous.includes(next) ? previous : [...previous, next]);
  };
  const campaignTab = tab === 'Campaign Performance';

  return <div className="f11-dashboard">
    <header className="f11-page-header"><div>
      <h1 className="text-3xl font-semibold text-[#191C1B]">Store Dashboard</h1>
      <p className="mt-1 text-base text-[#6D7974]">Monitor store activity and merchandising performance.</p>
    </div><button type="button" className="f11-refresh" aria-label="Refresh dashboard" disabled={refreshing} onClick={onRefresh}><RefreshCw size={16} aria-hidden="true"/></button></header>
    <div className="f11-tabs" role="tablist" aria-label="Dashboard views">
      {tabs.map((item, index) => <button key={item} type="button" id={tabId(item)} role="tab" aria-selected={tab === item}
        aria-controls={tabId(item) + '-panel'}
        tabIndex={tab === item ? 0 : -1} onClick={() => activate(item)} onKeyDown={event => {
          const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
            event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : null;
          if (nextIndex === null) return;
          event.preventDefault();
          activate(tabs[nextIndex]);
          document.getElementById(tabId(tabs[nextIndex]))?.focus();
        }}>{item}</button>)}
    </div>
    <div role="tabpanel" id={tabId('Overview') + '-panel'} aria-labelledby={tabId('Overview')} hidden={tab !== 'Overview'}>
      <Overview salesForPeriod={salesForPeriod} onCampaign={id => {
        setReportCampaign(String(id));
        activate('Campaign Performance');
        document.getElementById(tabId('Campaign Performance'))?.focus();
      }} />
    </div>
    <div role="tabpanel" id={tabId('Campaign Performance') + '-panel'} aria-labelledby={tabId('Campaign Performance')} hidden={!campaignTab}>
      {visited.includes('Campaign Performance') && <ReportsPanel campaigns={campaigns} campaign={reportCampaign} setCampaign={setReportCampaign} />}
    </div>
    <div role="tabpanel" id={tabId('Utility Analysis') + '-panel'} aria-labelledby={tabId('Utility Analysis')} hidden={tab !== 'Utility Analysis'}>
      {visited.includes('Utility Analysis') && <SnapshotPanel />}
    </div>
    <div role="tabpanel" id={tabId('Bundle Activity') + '-panel'} aria-labelledby={tabId('Bundle Activity')} hidden={tab !== 'Bundle Activity'}>
      {visited.includes('Bundle Activity') && <AdditionsPanel campaigns={campaigns} defaults={defaults} />}
    </div>
  </div>;
}
export function F11Dashboard({ salesForPeriod }: { salesForPeriod?: SalesForPeriod }) {
 const [revision,setRevision]=useState(0),[pendingCount,setPendingCount]=useState(0);
 const pending=useRef(new Set<symbol>()),refreshLock=useRef(false);
 const register=useCallback(()=>{
  const id=Symbol();pending.current.add(id);setPendingCount(pending.current.size);
  return()=>{if(pending.current.delete(id)){setPendingCount(pending.current.size);if(!pending.current.size)refreshLock.current=false;}};
 },[]);
 const refresh=()=>{if(refreshLock.current||pending.current.size)return;refreshLock.current=true;setRevision(value=>value+1);};
 return <RefreshContext.Provider value={{revision,register}}><DashboardContent salesForPeriod={salesForPeriod} refreshing={pendingCount>0||refreshLock.current} onRefresh={refresh}/></RefreshContext.Provider>;
}
