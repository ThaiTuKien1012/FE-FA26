import { useCallback, useEffect, useState } from 'react';
import { f07f08Api } from '../f07f08/f07f08.api';
import { CampaignAnalyticsDetails } from './CampaignAnalyticsDetails';
import { SimulationReport } from './SimulationReport';
import { Failure, Panel, useResource, type ActiveLayoutResource, type CampaignResource } from './dashboardResources';
import { f11Api } from './f11.api';
import { formatUtilityDate } from './f11.model';

export type CampaignMode = 'live' | 'simulation';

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
function ReportSelection({ campaignId, enabled, onMissing }: { campaignId: number; enabled: boolean; onMissing: () => void }) {
  const [reportId, setReportId] = useState<number | null>();
  const [missingReport, setMissingReport] = useState(false);
  const reports = useResource(useCallback((signal: AbortSignal) => f07f08Api.reports(campaignId, signal), [campaignId]), enabled);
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
      {selected !== undefined && <ReportDetail enabled={enabled} key={selected} id={selected} onMissing={() => {
        setReportId(null);
        setMissingReport(true);
        reports.retry();
      }} />}
    </>}
  </>;
}

function ReportDetail({ id, enabled, onMissing }: { id: number; enabled: boolean; onMissing: () => void }) {
  const report = useResource(useCallback((signal: AbortSignal) => f11Api.report(id, signal), [id]), enabled);
  const missing = (report.error as { status?: number })?.status === 404;
  useEffect(() => { if (missing) onMissing(); }, [missing, onMissing]);
  return <>
    {report.loading && <p role="status">Loading report…</p>}
    {!!report.error && !missing && <Failure error={report.error} retry={report.retry} />}
    {report.data && <SimulationReport report={report.data} />}
  </>;
}

export function CampaignAnalyticsPanel({ visible, campaigns, activeLayout, selection, setSelection, mode, setMode }: {
  visible: boolean; campaigns: CampaignResource; activeLayout: ActiveLayoutResource; selection: string | undefined;
  setSelection: (value: string) => void; mode: CampaignMode; setMode: (mode: CampaignMode) => void;
}) {
  const [missingCampaign, setMissingCampaign] = useState(false);
  const active = campaigns.data?.items.find(item => item.status === 'ACTIVE');
  const id = selection ?? (active ? String(active.campaignId) : '');
  useEffect(() => { if (selection === undefined && id) setSelection(id); }, [id, selection, setSelection]);
  const campaign = campaigns.data?.items.find(item => String(item.campaignId) === id);
  const missingFromList = !!id && !!campaigns.data && !campaigns.loading && !campaign;
  const clearMissingCampaign = useCallback(() => {
    setMissingCampaign(true);
    setSelection('');
    campaigns.retry();
  }, [campaigns.retry, setSelection]);
  const missing = missingFromList || (missingCampaign && !id);
  const chosen = campaign?.selectedLayoutId;
  const selectedLayout = chosen == null ? null : chosen === campaign?.layoutAId ? 'A' : chosen === campaign?.layoutBId ? 'B' : null;
  const applied = activeLayout.data?.layout;
  const appliedLayout = campaign?.status === 'ACTIVE' && !activeLayout.loading && activeLayout.data?.campaign?.status === 'ACTIVE'
    && String(activeLayout.data.campaign.campaignId) === id && applied && String(applied.campaignId) === id ? applied.role : null;
  return <div className="f11-campaign-analytics">
    <Panel title="Campaign Analytics">
      <div className="f11-campaign-toolbar">
        <label className="f11-field">Campaign
          <select disabled={campaigns.loading || !!campaigns.error} value={id} onChange={event => { setMissingCampaign(false); setSelection(event.target.value); }}>
            <option value="">Select a campaign</option>
            {id && !campaign && <option value={id} disabled>Selected campaign unavailable</option>}
            {campaigns.data?.items.map(item => <option key={item.campaignId} value={item.campaignId}>{item.name} · {item.status}</option>)}
          </select>
        </label>
        <div className="f11-campaign-modes" role="group" aria-label="Campaign results">
          <button type="button" aria-pressed={mode === 'live'} onClick={() => setMode('live')}>Live Results</button>
          <button type="button" aria-pressed={mode === 'simulation'} onClick={() => setMode('simulation')}>Simulation Results</button>
        </div>
      </div>
      {campaigns.loading && <p role="status">Loading Store campaigns…</p>}
      {!!campaigns.error && <Failure error={campaigns.error} retry={campaigns.retry} />}
      {campaigns.data?.items.length === 0 && <p>No Store campaigns yet.</p>}
      {!id && !!campaigns.data?.items.length && <p className="f11-muted">Select a campaign to view its performance.</p>}
      {missing && <div className="f11-error" role="alert">
        <p>The selected campaign was not found. Select another Store campaign.</p>
        <button type="button" className="f11-button" onClick={() => { setMissingCampaign(false); setSelection(''); }}>Choose another campaign</button>
      </div>}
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
    {!missing && campaign && <div key={id}>
      {visible && mode === 'live' && <Panel title="Live Results">
        <p className="f11-muted">Store Revenue covers all Store orders recognized during the campaign’s ACTIVE periods.</p>
        <CampaignAnalyticsSelection campaignId={campaign.campaignId} onMissing={clearMissingCampaign} />
      </Panel>}
      <div hidden={mode !== 'simulation'}>
        <Panel title="Layout Comparison">
          <p className="f11-simulation-label">Simulated results</p>
          <p className="f11-muted">Saved offline replay of historical transactions used to estimate layout performance.</p>
          <ReportSelection campaignId={campaign.campaignId} enabled={visible && mode === 'simulation'} onMissing={clearMissingCampaign} />
        </Panel>
      </div>
    </div>}
  </div>;
}
