import { displayDateToIso } from '../../utils/dateTime';
import { authService } from '../../services/authService';
import { DashboardMetricCard } from './DashboardMetricCard';
import { OverviewRange, RevenueOverview, SalesKpis, TopSellingProducts, type SalesForPeriod } from './OverviewAnalytics';
import { getPathForScreen } from '../../utils/navigationRouter';
import { Info, PackageOpen, RefreshCw } from 'lucide-react';
import { NoTransactionDataOr } from '../guidance/NoTransactionDataPanel';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { f07f08Api } from '../f07f08/f07f08.api';
import { AppDatePicker } from '../../components/common/AppDatePicker';
import { f11Api } from './f11.api';
import { defaultPeriod, formatVnd, formatCount, formatScore, formatUtilityDate, periodError, shiftDate } from './f11.model';
import { BundleActivity } from './BundleActivity';
import type { Period, SnapshotUtility } from './f11.types';
import { CampaignAnalyticsPanel, type CampaignMode } from './CampaignAnalyticsPanel';
import { RefreshContext, useResource, Failure, Panel, type Resource, type CampaignResource } from './dashboardResources';
import { useActiveCampaignAnalytics } from './useActiveCampaignAnalytics';
import './f11.css';

const utilityHelp = 'Utility calculated from historical transactions and adjusted using business priorities. It is not actual profit.';
const transactionPeriod = (snapshot: SnapshotUtility) =>
  formatUtilityDate(snapshot.rangeStart) + ' – ' + formatUtilityDate(snapshot.rangeEnd);

function UtilitySummaryValues({ snapshot }: { snapshot: SnapshotUtility }) {
  return <>
    <div className="f11-utility-score">
      <h3>Weighted Utility Score <span className="f11-info">
        <button type="button" aria-label={utilityHelp}><Info size={15} aria-hidden="true" /></button>
        <span role="tooltip">{utilityHelp}</span>
      </span></h3>
      <strong>{formatScore(snapshot.totalWeightedUtility)}</strong>
    </div>
    <dl className="f11-utility-meta">
      <div><dt>Transaction period</dt><dd>{transactionPeriod(snapshot)}</dd></div>
      <div><dt>Priority assessment date</dt><dd>{formatUtilityDate(snapshot.analysisDate)}</dd></div>
      <div><dt>Snapshot created</dt><dd>{formatUtilityDate(snapshot.createdAt, true)}</dd></div>
      <div><dt>Status</dt><dd><span className="f11-utility-badge">Completed</span></dd></div>
    </dl>
    <p className="f11-muted">The priority assessment date is when priority factors were evaluated. Product Analysis (Mining) is a separate step.</p>
  </>;
}

function SnapshotPanel() {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [selection, setSelection] = useState<SnapshotUtility>();
  const summary = useRef<HTMLDivElement>(null);
  const selectedId = selection?.snapshotId;
  const history = useResource(useCallback((signal: AbortSignal) => f11Api.snapshots(page, size, signal), [page, size]));
  const latest = useResource(useCallback((signal: AbortSignal) => f11Api.snapshots(0, 1, signal), []));
  const selected = useResource(useCallback((signal: AbortSignal) => f11Api.snapshots(0, 1, signal, selectedId), [selectedId]), selectedId !== undefined);
  const latestSnapshot = latest.data?.items[0];
  const current = selection ? selected : latest;
  const currentSnapshot = selection ? selected.data?.items.find(item => item.snapshotId === selectedId) : latestSnapshot;
  const requestedId = selectedId ?? latestSnapshot?.snapshotId;
  const missing = !!selection && !selected.loading && ((selected.error as { status?: number })?.status === 404 || (!!selected.data && !currentSnapshot));
  const options = new Map<number, SnapshotUtility>();
  for (const item of [latestSnapshot, ...history.data?.items ?? [], currentSnapshot ?? selection]) {
    if (item) options.set(item.snapshotId, item);
  }
  return <div className="f11-utility">
    <div ref={summary} tabIndex={-1} aria-label="Selected utility snapshot">
      <Panel title="Utility summary">
        <p className="f11-muted">Weighted Utility reflects historical product utility adjusted for inventory and seasonal priorities. It does not represent actual revenue or profit.</p>
        {options.size > 0 && <label className="f11-field f11-utility-picker">Utility snapshot
          <select value={requestedId ?? ''} onChange={event => setSelection(options.get(Number(event.target.value)))}>
            {requestedId === undefined && <option value="">Select a snapshot</option>}
            {[...options.values()].map(item => <option value={item.snapshotId} key={item.snapshotId}>
              {item.snapshotId === latestSnapshot?.snapshotId ? 'Latest snapshot · ' : ''}
              {formatUtilityDate(item.createdAt, true)} · {transactionPeriod(item)} · #{item.snapshotId}
            </option>)}
          </select>
        </label>}
        {current.loading && <p role="status">Loading utility summary…</p>}
        {missing && <p className="f11-error" role="alert">The selected snapshot is no longer available.</p>}
        {!!current.error && !missing && <><p className="f11-muted">Utility data unavailable.</p><Failure error={current.error} retry={current.retry} /></>}
        {selection && (missing || !!current.error || selectedId !== latestSnapshot?.snapshotId) &&
          <button type="button" className="f11-button" onClick={() => { setSelection(undefined); if (latest.error) latest.retry(); }}>View latest snapshot</button>}
        {currentSnapshot && <UtilitySummaryValues snapshot={currentSnapshot} />}
        {!selection && latest.data?.items.length === 0 &&
          <NoTransactionDataOr><p role="status">No completed snapshots.</p></NoTransactionDataOr>}
      </Panel>
    </div>
    <Panel title="Snapshot history">
      <div className="f11-utility-history-heading">
        <p className="f11-muted">Completed utility snapshots, newest first.</p>
        <label className="f11-field">Snapshots per page
          <select value={size} onChange={event => { setSize(Number(event.target.value)); setPage(0); }}>
            {[20, 50, 100].map(value => <option key={value}>{value}</option>)}
          </select>
        </label>
      </div>
      {history.loading && <p role="status">Loading snapshot history…</p>}
      {!!history.error && <Failure error={history.error} retry={history.retry} />}
      {history.data?.items.length === 0 && <p className="f11-muted" role="status">{page === 0 ? 'Snapshot history is empty.' : 'No snapshots on this page.'}</p>}
      {!!history.data?.items.length && <div className="f11-table-scroll f11-utility-table" tabIndex={0} role="region" aria-label="Utility snapshots">
        <table className="f11-table" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Snapshot created</th><th role="columnheader" scope="col">Transaction period</th><th role="columnheader" scope="col">Priority assessment date</th><th role="columnheader" scope="col">Weighted Utility Score</th><th role="columnheader" scope="col">Action</th></tr></thead>
          <tbody role="rowgroup">{history.data.items.map(item => {
            const viewing = requestedId === item.snapshotId && !missing && !current.error;
            return <tr role="row" key={item.snapshotId} data-viewing={viewing || undefined}>
              <th role="rowheader" scope="row">{formatUtilityDate(item.createdAt, true)}{item.snapshotId === latestSnapshot?.snapshotId && <span className="f11-utility-badge">Latest</span>}</th>
              <td role="cell" data-label="Transaction period">{transactionPeriod(item)}</td><td role="cell" data-label="Priority assessment date">{formatUtilityDate(item.analysisDate)}</td><td role="cell" data-label="Weighted Utility Score">{formatScore(item.totalWeightedUtility)}</td>
              <td role="cell">{viewing ? <span className="f11-utility-viewing">Viewing</span> : <button type="button" className="f11-button" onClick={() => {
                setSelection(item);
                if (selectedId === item.snapshotId && selected.error) selected.retry();
                summary.current?.focus();
              }}>View<span className="sr-only"> snapshot created {formatUtilityDate(item.createdAt, true)}</span></button>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
      <div className="f11-actions f11-pagination">
        <button type="button" className="f11-button" disabled={page === 0 || history.loading} onClick={() => setPage(value => value - 1)}>Previous page</button>
        <span>Page {page + 1}{history.data && ` · ${formatCount(history.data.totalElements)} snapshots`}</span>
        <button type="button" className="f11-button" disabled={!history.data || history.loading || (page + 1) * size >= history.data.totalElements} onClick={() => setPage(value => value + 1)}>Next page</button>
      </div>
    </Panel>
  </div>;
}
function AdditionsPanel({ campaigns }: { campaigns: CampaignResource }) {
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState(defaultPeriod);
  const [invalidDraft, setInvalidDraft] = useState({ from: false, to: false });
  const [campaign, setCampaign] = useState('');
  const today = defaultPeriod().to;
  const { from, to } = preset === 'custom' ? custom : { from: shiftDate(today, 1 - Number(preset)), to: today };
  const validation = preset === 'custom'
    ? invalidDraft.from || invalidDraft.to ? 'Enter both valid dates.' : periodError(from, to)
    : null;
  const knownCampaign = campaigns.data?.items.find(item => String(item.campaignId) === campaign);
  const campaignMissing = !!campaign && !!campaigns.data && !campaigns.loading && !knownCampaign;
  const resource = useResource(useCallback((signal: AbortSignal) => f11Api.additions({
    from, to, ...(campaign ? { campaignId: Number(campaign) } : {}),
  }, signal), [from, to, campaign]), !validation && !campaignMissing);
  const notFound = !!campaign && (resource.error as { status?: number })?.status === 404;
  useEffect(() => {
    if (notFound) campaigns.retry();
  }, [notFound]);
  const unavailable = campaignMissing || notFound;
  const data = !validation && !unavailable ? resource.data : undefined;
  function dateInput(field: keyof Period, label: string) {
    return <label className="f11-field">{label}<AppDatePicker aria-label={label} required value={custom[field]}
      onDraftChange={value => setInvalidDraft(previous => ({ ...previous, [field]: !displayDateToIso(value) }))}
      onChange={value => setCustom(previous => ({ ...previous, [field]: value }))} /></label>;
  }
  return <div className="f11-bundle-activity">
    <Panel title="Bundle Activity">
      <div className="f11-bundle-filters">
        <label className="f11-field">Date range
          <select value={preset} onChange={event => {
            if (event.target.value !== 'custom') setInvalidDraft({ from: false, to: false });
            setPreset(event.target.value);
          }}>
            <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option><option value="custom">Custom range</option>
          </select>
        </label>
        {preset === 'custom' && <>{dateInput('from', 'From')}{dateInput('to', 'To')}</>}
        <label className="f11-field">Campaign filter
          <select value={campaign} onChange={event => setCampaign(event.target.value)}>
            <option value="">All campaigns</option>
            {campaign && !knownCampaign && <option value={campaign} disabled>Selected campaign unavailable</option>}
            {campaigns.data?.items.map(item => <option value={item.campaignId} key={item.campaignId}>{item.name} · {item.status}</option>)}
          </select>
        </label>
      </div>
      {campaigns.loading && <p className="f11-muted" role="status">Loading Store campaigns…</p>}
      {!!campaigns.error && <Failure error={campaigns.error} retry={campaigns.retry} />}
      {validation && <p className="f11-error" role="alert">{validation}</p>}
      {unavailable && <div className="f11-error" role="alert">
        <p>The selected campaign is no longer available.</p>
        <button type="button" className="f11-button" onClick={() => setCampaign('')}>Show all campaigns</button>
      </div>}
      {!validation && !unavailable && resource.loading && <p role="status">Loading bundle activity…</p>}
      {!validation && !unavailable && !!resource.error && <><p className="f11-muted">Bundle activity data unavailable.</p><Failure error={resource.error} retry={resource.retry} /></>}
      {data && <p className="f11-muted">Showing {formatUtilityDate(data.from)} – {formatUtilityDate(data.to)} · Store local time</p>}
    </Panel>
    <BundleActivity data={data} />
  </div>;
}
const tabs = ['Overview', 'Campaign Analytics', 'Utility Analysis', 'Bundle Activity'] as const;
type Tab = typeof tabs[number];
const tabId = (tab: Tab) => 'f11-' + tabs.indexOf(tab);

function CurrentCampaign({ onOpen, current }: { onOpen: (id: number) => void; current: ReturnType<typeof useActiveCampaignAnalytics> }) {
  const { campaign, layout: resource, metrics, analytics } = current;
  const deployed = campaign?.activatedAt ? Date.parse(campaign.activatedAt) : NaN;
  const appliedRole = current.appliedLayout?.role;
  return <Panel title="Current Campaign">
    {!resource.settled && !resource.error && <p role="status">Loading current campaign…</p>}
    {!!resource.error && <Failure error={resource.error} retry={resource.retry} />}
    {resource.settled && (!campaign ? <p>No active campaign.</p> : <>
      <div className="f11-current-title"><h3>{campaign.name}</h3><span>Active</span></div>
      <p className="f11-muted">{Number.isFinite(deployed) ? 'Deployed ' + new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
      }).format(deployed) + ' · Store local time' : 'Deployment time unavailable'}</p>
      {(appliedRole === 'A' || appliedRole === 'B') && <p>Applied Layout {appliedRole}</p>}
      {analytics.loading && <p role="status">Loading campaign analytics…</p>}
      {!!analytics.error && <Failure error={analytics.error} retry={analytics.retry} />}
      {metrics && <dl className="f11-campaign-metrics">
        <div><dt>Revenue During Campaign</dt><dd>{metrics.revenue === null ? 'Unavailable' : formatVnd(metrics.revenue)}</dd></div>
        <div><dt>Completed Paid Orders During Campaign</dt><dd>{metrics.orders === null ? 'Unavailable' : formatCount(metrics.orders)}</dd></div>
      </dl>}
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

function Overview({ onCampaign, salesForPeriod, current }: { onCampaign: (id: number) => void; salesForPeriod?: SalesForPeriod; current: ReturnType<typeof useActiveCampaignAnalytics> }) {
  const [period, setPeriod] = useState(defaultPeriod);
  const sales = salesForPeriod?.(period) ?? { status: 'unavailable' };
  const push = useResource(useCallback((signal: AbortSignal) => f11Api.dueBatches(signal), []));
  return <div className="f11-overview">
    <OverviewRange onChange={setPeriod} />
    <div className="f11-kpis">
      <SalesKpis sales={sales} />
      <DashboardMetricCard title="Batches to Prioritize" icon={PackageOpen} variant="inventory"
        status={push.loading ? 'loading' : push.error ? 'error' : 'ready'}
        value={push.data?.totalElements == null ? undefined : formatCount(push.data.totalElements)}
        scope={push.data?.asOfDate && 'As of ' + push.data.asOfDate.split('-').reverse().join('-')}
        help="Sellable batches that have reached their Push Day. Push Day is separate from the expiry date." />
    </div>
    {sales.status === 'unavailable' && <p className="f11-muted f11-analytics-notice">Sales and engagement data are not available yet.</p>}
    <div className="f11-overview-grid">
      <RevenueOverview sales={sales} />
      <CurrentCampaign onOpen={onCampaign} current={current} />
      <TopSellingProducts sales={sales} />
      <InventoryPriorities push={push} />
    </div>
  </div>;
}
function subscribeToNavigation(listener: () => void) {
  window.addEventListener('popstate', listener);
  return () => window.removeEventListener('popstate', listener);
}
const requestedCampaign = () => new URLSearchParams(window.location.search).get('campaignId');

function DashboardContent({requestedId,refreshing,onRefresh,salesForPeriod}:{requestedId:string | null;refreshing:boolean;onRefresh:()=>void;salesForPeriod?:SalesForPeriod}) {
  const [tab, setTab] = useState<Tab>(requestedId !== null ? 'Campaign Analytics' : 'Overview');
  const [selectedCampaign, setSelectedCampaign] = useState<string | undefined>(requestedId ?? undefined);
  const [campaignMode, setCampaignMode] = useState<CampaignMode>('live');
  const activeLayout = useResource(useCallback((signal: AbortSignal) => f07f08Api.activeLayout(signal), []));
  const current = useActiveCampaignAnalytics(activeLayout, tab === 'Overview');
  const [visited, setVisited] = useState<Tab[]>(['Overview', tab]);
  const campaigns = useResource(useCallback((signal: AbortSignal) => f07f08Api.campaigns(signal), []));
  const activate = (next: Tab) => {
    setTab(next);
    setVisited(previous => previous.includes(next) ? previous : [...previous, next]);
  };
  const campaignTab = tab === 'Campaign Analytics';

  return <div className="f11-dashboard">
    <header className="f11-page-header"><div>
      <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#191C1B]">Store Dashboard</h1>
      <p className="mt-1 text-sm sm:text-base leading-6 text-[#6D7974]">Monitor store activity and merchandising performance.</p>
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
      <Overview salesForPeriod={salesForPeriod} current={current} onCampaign={id => {
        setSelectedCampaign(String(id));
        setCampaignMode('live');
        activate('Campaign Analytics');
        document.getElementById(tabId('Campaign Analytics'))?.focus();
      }} />
    </div>
    <div role="tabpanel" id={tabId('Campaign Analytics') + '-panel'} aria-labelledby={tabId('Campaign Analytics')} hidden={!campaignTab}>
      {visited.includes('Campaign Analytics') && <CampaignAnalyticsPanel visible={campaignTab} campaigns={campaigns} activeLayout={activeLayout} selection={selectedCampaign} setSelection={setSelectedCampaign} mode={campaignMode} setMode={setCampaignMode} />}
    </div>
    <div role="tabpanel" id={tabId('Utility Analysis') + '-panel'} aria-labelledby={tabId('Utility Analysis')} hidden={tab !== 'Utility Analysis'}>
      {visited.includes('Utility Analysis') && <SnapshotPanel />}
    </div>
    <div role="tabpanel" id={tabId('Bundle Activity') + '-panel'} aria-labelledby={tabId('Bundle Activity')} hidden={tab !== 'Bundle Activity'}>
      {visited.includes('Bundle Activity') && <AdditionsPanel campaigns={campaigns} />}
    </div>
  </div>;
}
export function F11Dashboard({ salesForPeriod }: { salesForPeriod?: SalesForPeriod }) {
 const requestedId = useSyncExternalStore(subscribeToNavigation, requestedCampaign, () => null);
 const [revision,setRevision]=useState(0),[pendingCount,setPendingCount]=useState(0);
 const pending=useRef(new Set<symbol>()),refreshLock=useRef(false);
 const register=useCallback(()=>{
  const id=Symbol();pending.current.add(id);setPendingCount(pending.current.size);
  return()=>{if(pending.current.delete(id)){setPendingCount(pending.current.size);if(!pending.current.size)refreshLock.current=false;}};
 },[]);
 const refresh=()=>{if(refreshLock.current||pending.current.size)return;refreshLock.current=true;setRevision(value=>value+1);};
 return <RefreshContext.Provider value={{revision,register}}><DashboardContent key={JSON.stringify(requestedId)} requestedId={requestedId} salesForPeriod={salesForPeriod} refreshing={pendingCount>0||refreshLock.current} onRefresh={refresh}/></RefreshContext.Provider>;
}
