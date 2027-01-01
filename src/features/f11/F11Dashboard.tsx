import { CampaignLivePerformance } from './CampaignLivePerformance';
import { SimulationReport } from './SimulationReport';
import { displayDateToIso } from '../../utils/dateTime';
import { authService } from '../../services/authService';
import { OverviewKpi, OverviewRange, RevenueOverview, SalesKpis, TopSellingProducts, type SalesForPeriod } from './OverviewAnalytics';
import { getPathForScreen } from '../../utils/navigationRouter';
import { Info, RefreshCw } from 'lucide-react';
import { isMerchandiser, merchandiserError } from '../../utils/merchandiserCopy';
import { NoTransactionDataOr } from '../guidance/NoTransactionDataPanel';
import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { f07f08Api, type ActiveLayout, type CampaignView } from '../f07f08/f07f08.api';
import { AppDatePicker } from '../../components/common/AppDatePicker';
import { f11Api } from './f11.api';
import { defaultPeriod, dashboardError, formatCount, formatScore, formatUtilityDate, periodError, shiftDate } from './f11.model';
import { BundleActivity } from './BundleActivity';
import type { Period, SnapshotUtility } from './f11.types';
import { CampaignAnalyticsDetails } from './CampaignAnalyticsDetails';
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
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { ...current, retry };
}
function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="f11-error" role="alert"><p>{isMerchandiser() ? merchandiserError(error, dashboardError(error)) : dashboardError(error)}</p><button className="f11-button" onClick={retry}>Retry loading</button></div>;
}
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="f11-panel" aria-label={title}><h2>{title}</h2>{children}</section>;
}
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
type Resource<T> = ReturnType<typeof useResource<T>>;
type CampaignResource = ReturnType<typeof useResource<{ items: CampaignView[] }>>;
function CampaignPicker({ campaigns, value, onChange, optional = false, label }: { campaigns: CampaignResource; value: string; onChange: (value: string) => void; optional?: boolean; label: string }) {
  return <>
    <label className="f07-field">{label}<select value={value} onChange={event => onChange(event.target.value)} disabled={campaigns.loading || !!campaigns.error}><option value="">{optional ? 'All Store campaigns' : 'Select a campaign'}</option>{campaigns.data?.items.map(item => <option value={item.campaignId} key={item.campaignId}>{item.name} · {item.status}</option>)}</select></label>
    {campaigns.loading && <p role="status">Loading Store campaigns…</p>}
    {!!campaigns.error && <Failure error={campaigns.error} retry={campaigns.retry} />}
    {campaigns.data?.items.length === 0 && <p>No Store campaigns yet.</p>}
  </>;
}
function CampaignAnalyticsSelection({ campaignId, onMissing }: { campaignId: number; onMissing: () => void }) {
  const resource = useResource(useCallback((signal: AbortSignal) => f11Api.campaignAnalytics(campaignId, signal), [campaignId]));
  const status = (resource.error as { status?: number })?.status;
  const missing = status === 404 || (status === 403 && typeof window !== 'undefined' && !!window.history.state?.fromNotification);
  useEffect(() => { if (missing) onMissing(); }, [missing, onMissing]);
  return <>
    {resource.loading && <p role="status">Loading campaign analytics…</p>}
    {!!resource.error && !missing && <Failure error={resource.error} retry={resource.retry} />}
    {resource.data && <CampaignAnalyticsDetails data={resource.data} />}
  </>;
}
function CampaignAnalyticsPanel({ campaigns }: { campaigns: CampaignResource }) {
  const [campaign, setCampaign] = useState(() => typeof window === 'undefined' ? ''
    : new URLSearchParams(window.location.search).get('campaignId') ?? '');
  const [missing, setMissing] = useState(false);
  const selected = campaigns.data?.items.find(item => String(item.campaignId) === campaign);
  const unknownSelection = !!campaign && !!campaigns.data && !selected;
  return <Panel title="Campaign analytics">
    <p className="f07-muted">Store Revenue covers all Store orders recognized during the campaign’s ACTIVE periods.</p>
    <div className="f11-analytics-picker">
      <CampaignPicker campaigns={campaigns} value={selected ? campaign : ''} label="Analytics campaign"
        onChange={value => { setCampaign(value); setMissing(false); }} />
    </div>
    {(missing || unknownSelection) && <p role="alert">The selected campaign was not found. Select another Store campaign.</p>}
    {selected && <CampaignAnalyticsSelection key={selected.campaignId} campaignId={selected.campaignId} onMissing={() => {
      setCampaign('');
      setMissing(true);
      campaigns.retry();
    }} />}
  </Panel>;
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
type CampaignMode = 'live' | 'simulation';
type ActiveLayoutResource = Resource<ActiveLayout>;

function ReportSelection({ campaignId, onMissing }: { campaignId: number; onMissing: () => void }) {
  const [reportId, setReportId] = useState<number | null>();
  const [missingReport, setMissingReport] = useState(false);
  const reports = useResource(useCallback((signal: AbortSignal) => f07f08Api.reports(campaignId, signal), [campaignId]));
  const campaignMissing = (reports.error as { status?: number })?.status === 404;
  useEffect(() => { if (campaignMissing) onMissing(); }, [campaignMissing, onMissing]);
  const items = reports.data?.items;
  const sorted = [...items ?? []].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || b.reportId - a.reportId);
  const selected = reportId === undefined ? sorted[0]?.reportId : sorted.find(item => item.reportId === reportId)?.reportId;
  useEffect(() => {
    if (reportId === undefined && selected !== undefined) setReportId(selected);
    else if (reportId != null && items && selected === undefined) {
      setReportId(null);
      setMissingReport(true);
    }
  }, [items, reportId, selected]);
  return <>
    {reports.loading && <p role="status">Loading saved reports…</p>}
    {!!reports.error && !campaignMissing && <Failure error={reports.error} retry={reports.retry} />}
    {missingReport && <p role="alert">The selected report was not found. Select another saved report.</p>}
    {items && <>
      {items.length === 0 ? <p role="status">No saved simulation reports for this campaign.</p> :
        <label className="f11-field f11-report-picker">Simulation report
          <select value={selected ?? ''} onChange={event => {
            setReportId(event.target.value ? Number(event.target.value) : null);
            setMissingReport(false);
          }}>
            <option value="">Select a saved report</option>
            {sorted.map(item => <option key={item.reportId} value={item.reportId}>
              {formatUtilityDate(item.createdAt, true)} · {formatUtilityDate(item.rangeStart)} – {formatUtilityDate(item.rangeEnd)} · #{item.reportId}
            </option>)}
          </select>
        </label>}
      {selected !== undefined && <ReportDetail key={selected} id={selected} onMissing={() => {
        setReportId(null);
        setMissingReport(true);
        reports.retry();
      }} />}
    </>}
  </>;
}

function ReportDetail({ id, onMissing }: { id: number; onMissing: () => void }) {
  const report = useResource(useCallback((signal: AbortSignal) => f11Api.report(id, signal), [id]));
  const missing = (report.error as { status?: number })?.status === 404;
  useEffect(() => { if (missing) onMissing(); }, [missing, onMissing]);
  return <>
    {report.loading && <p role="status">Loading report…</p>}
    {!!report.error && !missing && <Failure error={report.error} retry={report.retry} />}
    {report.data && <SimulationReport report={report.data} />}
  </>;
}

function CampaignResults({ campaign, campaignId, mode, onMissing }: { campaign?: CampaignView; campaignId: number; mode: CampaignMode; onMissing: () => void }) {
  const [visitedSimulation, setVisitedSimulation] = useState(false);
  const showSimulation = !!campaign && mode === 'simulation';
  useEffect(() => { if (showSimulation) setVisitedSimulation(true); }, [showSimulation]);
  return <>
    <div hidden={!campaign || mode !== 'live'}>
      {campaign && <CampaignLivePerformance deployed={!!campaign.activatedAt || campaign.status === 'ACTIVE'} />}
    </div>
    <div hidden={!showSimulation}>
      {(showSimulation || visitedSimulation) && <Panel title="Layout Comparison">
        <p className="f11-simulation-label">Simulated results</p>
        <p className="f11-muted">Saved offline replay of historical transactions used to estimate layout performance.</p>
        <ReportSelection campaignId={campaignId} onMissing={onMissing} />
      </Panel>}
    </div>
  </>;
}

function CampaignPerformance({ campaigns, activeLayout, selection, setSelection, mode, setMode }: {
  campaigns: CampaignResource; activeLayout: ActiveLayoutResource; selection: string | undefined;
  setSelection: (value: string) => void; mode: CampaignMode; setMode: (mode: CampaignMode) => void;
}) {
  const [missingReportsFor, setMissingReportsFor] = useState<string>();
  const active = campaigns.data?.items.find(item => item.status === 'ACTIVE');
  const id = selection ?? (active ? String(active.campaignId) : '');
  useEffect(() => { if (selection === undefined && id) setSelection(id); }, [id, selection, setSelection]);
  const listed = campaigns.data?.items.find(item => String(item.campaignId) === id);
  const missingFromList = !!id && !!campaigns.data && !campaigns.loading && !listed;
  const detail = useResource(useCallback((signal: AbortSignal) => f07f08Api.campaign(Number(id), signal), [id]), !!id && !missingFromList);
  const missingDetail = (detail.error as { status?: number })?.status === 404;
  useEffect(() => { if (missingDetail) campaigns.retry(); }, [missingDetail]);
  const refreshAfterMissingReports = useCallback(() => {
    setMissingReportsFor(id);
    campaigns.retry();
  }, [id, campaigns.retry]);
  const missing = missingDetail || missingFromList || (!!id && missingReportsFor === id);
  const campaign = detail.data;
  const chosen = campaign?.selectedLayoutId;
  const selectedLayout = chosen == null ? null : chosen === campaign?.layoutAId ? 'A' : chosen === campaign?.layoutBId ? 'B' : null;
  const applied = activeLayout.data?.layout;
  const appliedLayout = campaign?.status === 'ACTIVE' && !activeLayout.loading && activeLayout.data?.campaign?.status === 'ACTIVE'
    && String(activeLayout.data.campaign.campaignId) === id && applied && String(applied.campaignId) === id ? applied.role : null;
  return <div className="f11-campaign-performance">
    <Panel title="Campaign Performance">
      <div className="f11-campaign-toolbar">
        <label className="f11-field">Campaign
          <select value={id} onChange={event => { setMissingReportsFor(undefined); setSelection(event.target.value); }}>
            <option value="">Select a campaign</option>
            {id && !listed && <option value={id} disabled>Selected campaign unavailable</option>}
            {campaigns.data?.items.map(item => <option key={item.campaignId} value={item.campaignId}>{item.name} · {item.status}</option>)}
          </select>
        </label>
        <div className="f11-campaign-modes" role="group" aria-label="Performance view">
          <button type="button" aria-pressed={mode === 'live'} onClick={() => setMode('live')}>Live Performance</button>
          <button type="button" aria-pressed={mode === 'simulation'} onClick={() => setMode('simulation')}>Simulation Results</button>
        </div>
      </div>
      {campaigns.loading && <p role="status">Loading Store campaigns…</p>}
      {!!campaigns.error && <Failure error={campaigns.error} retry={campaigns.retry} />}
      {campaigns.data?.items.length === 0 && <p>No Store campaigns yet.</p>}
      {!id && !!campaigns.data?.items.length && <p className="f11-muted">Select a campaign to view its performance.</p>}
      {missing && <div className="f11-error" role="alert">
        <p>The selected campaign is no longer available.</p>
        <button type="button" className="f11-button" onClick={() => { setMissingReportsFor(undefined); setSelection(''); }}>Choose another campaign</button>
      </div>}
      {id && !missing && detail.loading && <p role="status">Loading campaign details…</p>}
      {!missing && !!detail.error && <Failure error={detail.error} retry={detail.retry} />}
      {!missing && campaign && <>
        <div className="f11-current-title"><h3>{campaign.name}</h3><span>{campaign.status}</span></div>
        <dl className="f11-utility-meta f11-report-meta">
          {campaign.activatedAt && <div><dt>Activation date</dt><dd>{formatUtilityDate(campaign.activatedAt, true)}</dd></div>}
          {campaign.endedAt && <div><dt>End date</dt><dd>{formatUtilityDate(campaign.endedAt, true)}</dd></div>}
          {selectedLayout && <div><dt>Selected Layout</dt><dd>Layout {selectedLayout}</dd></div>}
          {appliedLayout && <div><dt>Applied Layout</dt><dd>Layout {appliedLayout}</dd></div>}
        </dl>
      </>}
    </Panel>
    {!missing && id && <CampaignResults key={id} campaignId={Number(id)} campaign={campaign} mode={mode} onMissing={refreshAfterMissingReports} />}
  </div>;
}
const tabs = ['Overview', 'Utility Analysis', 'Bundle Activity', 'Campaign Performance', 'Campaign analytics'] as const;
type Tab = typeof tabs[number];
const tabId = (tab: Tab) => 'f11-' + tabs.indexOf(tab);

function CurrentCampaign({ onOpen, resource }: { onOpen: (id: number) => void; resource: ActiveLayoutResource }) {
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

function Overview({ onCampaign, salesForPeriod, activeLayout }: { onCampaign: (id: number) => void; salesForPeriod?: SalesForPeriod; activeLayout: ActiveLayoutResource }) {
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
      <CurrentCampaign onOpen={onCampaign} resource={activeLayout} />
      <TopSellingProducts sales={sales} />
      <InventoryPriorities push={push} />
    </div>
  </div>;
}
function DashboardContent({refreshing,onRefresh,salesForPeriod}:{refreshing:boolean;onRefresh:()=>void;salesForPeriod?:SalesForPeriod}) {
  const [tab, setTab] = useState<Tab>(() => new URLSearchParams(window.location.search).has('campaignId') ? 'Campaign analytics' : 'Overview');
  const [reportCampaign, setReportCampaign] = useState<string>();
  const [campaignMode, setCampaignMode] = useState<CampaignMode>('live');
  const activeLayout = useResource(useCallback((signal: AbortSignal) => f07f08Api.activeLayout(signal), []));
  const [visited, setVisited] = useState<Tab[]>(['Overview', tab]);
  const campaigns = useResource(useCallback((signal: AbortSignal) => f07f08Api.campaigns(signal), []));
  const activate = (next: Tab) => {
    setTab(next);
    setVisited(previous => previous.includes(next) ? previous : [...previous, next]);
  };
  const campaignTab = tab === 'Campaign Performance';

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
      <Overview salesForPeriod={salesForPeriod} activeLayout={activeLayout} onCampaign={id => {
        setReportCampaign(String(id));
        setCampaignMode('live');
        activate('Campaign Performance');
        document.getElementById(tabId('Campaign Performance'))?.focus();
      }} />
    </div>
    <div role="tabpanel" id={tabId('Campaign Performance') + '-panel'} aria-labelledby={tabId('Campaign Performance')} hidden={!campaignTab}>
      {visited.includes('Campaign Performance') && <CampaignPerformance campaigns={campaigns} activeLayout={activeLayout} selection={reportCampaign} setSelection={setReportCampaign} mode={campaignMode} setMode={setCampaignMode} />}

    </div>
    <div role="tabpanel" id={tabId('Campaign analytics') + '-panel'} aria-labelledby={tabId('Campaign analytics')} hidden={tab !== 'Campaign analytics'}>
      {visited.includes('Campaign analytics') && <CampaignAnalyticsPanel campaigns={campaigns} />}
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
 const [revision,setRevision]=useState(0),[pendingCount,setPendingCount]=useState(0);
 const pending=useRef(new Set<symbol>()),refreshLock=useRef(false);
 const register=useCallback(()=>{
  const id=Symbol();pending.current.add(id);setPendingCount(pending.current.size);
  return()=>{if(pending.current.delete(id)){setPendingCount(pending.current.size);if(!pending.current.size)refreshLock.current=false;}};
 },[]);
 const refresh=()=>{if(refreshLock.current||pending.current.size)return;refreshLock.current=true;setRevision(value=>value+1);};
 return <RefreshContext.Provider value={{revision,register}}><DashboardContent salesForPeriod={salesForPeriod} refreshing={pendingCount>0||refreshLock.current} onRefresh={refresh}/></RefreshContext.Provider>;
}
