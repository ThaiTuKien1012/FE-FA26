import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, FlaskConical, Play, RotateCcw, Send } from 'lucide-react';
import type { ActiveLayout, CampaignReport, CampaignView, LayoutSnapshot, LayoutView } from '../f07f08.api';
import { matchingReport } from '../f07.designer';
import { simulationUnavailableReason } from '../f08.simulation';
import { reportSourceLabel } from '../f07.analysis';
import { F08CampaignRejectionHistory } from './F08CampaignRejectionHistory';
import { F08ReportDetails } from './F08ReportDetails';
import { LayoutStatus } from './F07LayoutDesigner';

const nextDay = (date: string) => { const day = new Date(date + 'T00:00:00Z'); day.setUTCDate(day.getUTCDate() + 1); return day.toISOString().slice(0, 10); };
interface Props {
  campaign: CampaignView; a: LayoutView; b: LayoutView; reports: CampaignReport[]; snapshot?: LayoutSnapshot;
  merchant: boolean; storeAdmin: boolean; busy: boolean; dirty: boolean; active: ActiveLayout | null; feedbackError: string; feedbackNotice: string;
  embedded?: boolean;
  onDecide: (decision: 'KEEP_A' | 'CHOOSE_B', report: CampaignReport | null) => void;
  onAction: (kind: 'publish' | 'withdraw' | 'activate' | 'end' | 'rollback') => void;
  onReject: () => void;
  onSimulate: (start: string, end: string) => void; onDesign: () => void;
}

export function F08CampaignPanel({ campaign, a, b, reports, snapshot, merchant, storeAdmin, busy, dirty, active, feedbackError, feedbackNotice, embedded, onDecide, onAction, onReject, onSimulate, onDesign }: Props) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [reportId, setReportId] = useState<number | null>(null);
  const report = reports.find(item => item.reportId === reportId) || reports[0] || null;
  const currentReport = matchingReport(report, a, b);
  const snapshotUtility = currentReport && report ? {
    A: report.algorithmVersion === 'OFFLINE_REPLAY_V1' ? a.weightedUtilityScore
      : report.assumptions.comparisonMode === 'EQUAL_SIZE_TOP_N_OF_A' || /^OFFLINE_REPLAY_V[234]$/.test(report.algorithmVersion)
        ? b.equalSizeBaselineScore : null,
    B: b.weightedUtilityScore,
  } : undefined;
  const minimumDate = snapshot ? nextDay(snapshot.rangeEnd) : undefined;
  const datesValid = !!start && !!end && start <= end && (!minimumDate || start >= minimumDate);
  const disabled = busy || dirty;
  const simulationReason = simulationUnavailableReason({ campaign, a, b, merchant, busy, dirty });
  const simulationDatesDisabled = busy || campaign.status !== 'DRAFT';
  const selected = campaign.selectedLayoutId === b.layoutId ? b : campaign.selectedLayoutId === a.layoutId ? a : null;
  const canChoose = merchant && campaign.status === 'DRAFT';
  if (campaign.status === 'PUBLISHED') return <section className="f08-live-view" aria-label="Published campaign">
    <div className="f07-panel f08-live-card f08-review-card">
      <div className="f08-live-heading"><span className="f08-live-dot" aria-hidden="true" /><span>Ready for your store</span></div>
      <h2>{campaign.name}</h2>
      <p>Layout {selected?.role ?? (campaign.decision === 'CHOOSE_B' ? 'B' : 'A')} was selected for this campaign. Review its products before showing it in your store.{campaign.layoutBId !== null && storeAdmin ? ` Layout ${selected?.role === 'A' ? 'B' : 'A'} is available for comparison.` : ''}</p>
      <div className="f07-actions">
        {storeAdmin && <><button className="f07-button f07-primary" disabled={disabled} onClick={() => onAction('activate')}><Play size={15} />Show in store</button><button className="f07-button" disabled={disabled} onClick={onReject}>Reject campaign</button></>}
        {merchant && <button className="f07-button" disabled={disabled} onClick={() => onAction('withdraw')}>Withdraw to edit</button>}
        <button className="f07-button" onClick={onDesign}>Review selected Layout {selected?.role ?? (campaign.decision === 'CHOOSE_B' ? 'B' : 'A')} <ArrowUpRight size={15} /></button>
      </div>
      {feedbackError && <p role="alert" className="f07-alert">{feedbackError}</p>}
    </div>
    {reports.length > 0 && <details className="f07-panel f08-live-reports"><summary>Past analysis</summary><label className="f07-field">Saved reports<select aria-label="Saved simulation reports" value={report?.reportId} onChange={e => setReportId(Number(e.target.value))}>{reports.map(item => <option key={item.reportId} value={item.reportId}>Report #{item.reportId} · {item.rangeStart} – {item.rangeEnd}</option>)}</select></label>{report && <F08ReportDetails report={report} snapshotUtility={snapshotUtility} />}</details>}
    <F08CampaignRejectionHistory campaignId={campaign.campaignId} version={campaign.version} hideEmpty collapsed={embedded} />
  </section>;
  if (storeAdmin && campaign.status === 'DRAFT') return <section className="f08-live-view" aria-label="Draft campaign">
    <div className="f07-panel f08-live-card f08-review-card"><div className="f08-live-heading">Being prepared</div><h2>{campaign.name}</h2><p>{a.placements.length === 0 && (campaign.layoutBId === null || b.placements.length === 0)
      ? 'No products have been added to this campaign. A Merchandiser must add eligible products before sending a layout for review. If none are available, they can leave this campaign in Draft and create a new one.'
      : 'A Merchandiser is preparing the products. You can review the layout here.'}</p><button className="f07-button" onClick={onDesign}>View products <ArrowUpRight size={15} /></button></div>
    <F08CampaignRejectionHistory campaignId={campaign.campaignId} version={campaign.version} hideEmpty collapsed={embedded} />
  </section>;
  if (campaign.status === 'ACTIVE') return <section className="f08-live-view" aria-label="Active campaign">
    <div className="f07-panel f08-live-card">
      <div className="f08-live-main">
        <div className="f08-live-intro">
          <div className="f08-live-heading"><span className="f08-live-dot" aria-hidden="true" /><span>Live in your store</span></div>
          <h2>Layout {selected?.role ?? (campaign.decision === 'CHOOSE_B' ? 'B' : 'A')} is live</h2>
          <p>Customers are seeing this layout now.</p>
          <button className="f07-button f07-primary" onClick={onDesign}>{embedded ? 'View products' : 'View layout'} <ArrowUpRight size={16} /></button>
        </div>
        {!embedded && <div className="f08-live-layouts" aria-label="Campaign layouts">
          {[a, b].map(layout => <div key={layout.layoutId} className={`f08-live-layout ${selected?.layoutId === layout.layoutId ? 'is-current' : ''}`}>
            <span className="f08-live-letter">{layout.role}</span>
            <div><strong>Layout {layout.role}</strong><span>{selected?.layoutId === layout.layoutId ? 'Showing to customers' : 'Not in use'}</span></div>
            {selected?.layoutId === layout.layoutId && <CheckCircle2 size={19} aria-hidden="true" />}
          </div>)}
        </div>}
      </div>
      {storeAdmin && <div className="f08-live-manage"><button className="f07-button" disabled={disabled} onClick={() => onAction('end')}>End campaign</button>
        <button className="f07-button" disabled={disabled} onClick={() => onAction('rollback')}><RotateCcw size={15} />Restore previous campaign</button></div>}
      {feedbackError && <p role="alert" className="f07-alert">{feedbackError}</p>}
      {feedbackNotice && <p role="status" className="f07-success">{feedbackNotice}</p>}
    </div>
    {reports.length > 0 && <details className="f07-panel f08-live-reports">
      <summary>Past analysis</summary>
      <label className="f07-field">Saved reports<select aria-label="Saved simulation reports" value={report?.reportId} onChange={e => setReportId(Number(e.target.value))}>{reports.map(item => <option key={item.reportId} value={item.reportId}>Report #{item.reportId} · {item.rangeStart} – {item.rangeEnd}</option>)}</select></label>
      {report && <><small data-report-source>Source: {reportSourceLabel(report)}</small><F08ReportDetails report={report} snapshotUtility={snapshotUtility} /></>}
    </details>}
    <F08CampaignRejectionHistory campaignId={campaign.campaignId} version={campaign.version} hideEmpty collapsed={embedded} />
  </section>;
  const SimulationContainer = embedded ? 'details' : 'div';
  return <section className={`f07-campaign-grid ${embedded ? 'f08-compact-review' : ''}`}  aria-label="F08 Campaign and simulation">
    {!(embedded && canChoose) && <div className="f07-panel f07-campaign-card">
      <div className="f07-campaign-heading"><div><h2>{embedded ? 'Choose a layout to send for review' : campaign.name}</h2>{embedded && <p className="f07-muted">Store Admin will review your choice before it goes live.</p>}</div>{!embedded && <LayoutStatus value={campaign.status} />}</div>
      {!embedded && <p className="f07-muted">{active?.defaultLayout ? 'The default layout is active on the storefront.' : 'Active storefront campaign: ' + active?.campaign?.name}</p>}
      {dirty && <p role="status" className="f07-warning">Save or discard your Layout B changes before making campaign decisions.</p>}
      {!embedded && <div className="f07-step"><span>01</span><div><h3>Layout</h3><div className="f07-actions"><small>A</small><LayoutStatus value={a.status} /><small>B</small><LayoutStatus value={b.status} /><button className="f07-button" onClick={onDesign}>Open layout<ArrowUpRight size={14} /></button></div></div></div>}
      <div className="f07-step f08-choice-step">{!embedded && <span>02</span>}<div>{!embedded && <h3>Which layout should customers see?</h3>}{report && !currentReport && <p className="f07-warning">Report is from an older layout.</p>}
        <div className="f07-layout-choices" role="group" aria-label="Choose storefront layout">
          <button type="button" className={`f07-layout-choice ${campaign.decision === 'KEEP_A' ? 'is-selected' : ''}`} aria-label="Select Layout A" aria-pressed={campaign.decision === 'KEEP_A'} disabled={!canChoose || disabled || !a.valid || a.status !== 'READY'} onClick={() => onDecide('KEEP_A', report)}>
            <span className="f07-layout-choice-top"><span className="f07-layout-letter">A</span><LayoutStatus value={a.status} /></span>
            <strong>Layout A</strong><small>{a.source != null ? 'Products chosen for expiry and season.' : 'Products ranked by past purchases.'}</small>
            <span className="f07-layout-choice-selection"><CheckCircle2 size={17} />{campaign.decision === 'KEEP_A' ? 'Selected' : 'Choose this layout'}</span>
          </button>
          <button type="button" className={`f07-layout-choice ${campaign.decision === 'CHOOSE_B' ? 'is-selected' : ''}`} aria-label="Select Layout B" aria-pressed={campaign.decision === 'CHOOSE_B'} disabled={!canChoose || disabled || !b.valid || b.status !== 'READY'} onClick={() => onDecide('CHOOSE_B', report)}>
            <span className="f07-layout-choice-top"><span className="f07-layout-letter">B</span><LayoutStatus value={b.status} /></span>
            <strong>Layout B</strong><small>Product groups chosen from recommendations.</small>
            <span className="f07-layout-choice-selection"><CheckCircle2 size={17} />{campaign.decision === 'CHOOSE_B' ? 'Selected' : 'Choose this layout'}</span>
          </button>
        </div>
        {!campaign.decision && <p className="f07-layout-choice-prompt">Choose one layout before publishing the campaign.</p>}
      </div></div>
      <div className="f07-step f08-publish-step">{!embedded && <span>03</span>}<div>{!embedded && <h3>Publish & activate</h3>}{embedded && <p className="f07-muted">{selected ? `Layout ${selected.role} selected` : 'Select Layout A or B above'}</p>}<div className="f07-actions">
        {merchant && campaign.status === 'DRAFT' && <button className="f07-button f07-primary" disabled={disabled || !campaign.decision || !selected?.valid || selected.status !== 'READY'} onClick={() => onAction('publish')}><Send size={14} />{embedded ? 'Send to Store Admin' : 'Publish campaign'}</button>}
        {campaign.status === 'ENDED' && <p className="f07-muted">This campaign is no longer shown in your store. {active?.defaultLayout ? 'Your store is showing its usual product catalogue.' : `Customers are now seeing ${active?.campaign?.name ?? 'another campaign'}.`} To show a new layout, create a new campaign.</p>}
        {!merchant && campaign.status === 'DRAFT' && <p className="f07-muted">Waiting for a Merchandiser to choose and publish a layout.</p>}
      </div>{feedbackError && <p role="alert" className="f07-alert">{feedbackError}</p>}{feedbackNotice && <p role="status" className="f07-success">{feedbackNotice}</p>}</div></div>
    </div>}
    <SimulationContainer className="f07-panel f07-campaign-card f08-simulation-panel">
      {embedded && <summary>Compare with past sales (optional)</summary>}
      <div className="f07-panel-heading"><div><span className="f07-eyebrow">OFFLINE EVALUATION</span><h2>A/B simulation</h2></div><FlaskConical size={22} /></div>
      <p className="f07-muted">Estimate using past purchases</p>
      {merchant && <form onSubmit={event => { event.preventDefault(); if (datesValid && !simulationReason) onSimulate(start, end); }}>
        {snapshot && <p className="f07-muted">Training: {snapshot.rangeStart} – {snapshot.rangeEnd}. Evaluation starts from {minimumDate}.</p>}
        <div className="f07-date-grid"><label className="f07-field">Evaluation start<input aria-label="Evaluation start" type="date" min={minimumDate} required value={start} disabled={simulationDatesDisabled} onChange={e => setStart(e.target.value)} /></label><label className="f07-field">Evaluation end<input aria-label="Evaluation end" type="date" min={start || minimumDate} required value={end} disabled={simulationDatesDisabled} onChange={e => setEnd(e.target.value)} /></label></div>
        <button className="f07-button f07-primary" disabled={!!simulationReason || !datesValid} aria-describedby={simulationReason ? 'f08-simulation-status' : undefined}><FlaskConical size={15} />Run offline simulation</button>
        {simulationReason && <p id="f08-simulation-status" role="status" className="f07-muted">{simulationReason}</p>}
      </form>}
      {reports.length > 0 && <label className="f07-field">Saved reports<select aria-label="Saved simulation reports" value={report?.reportId} onChange={e => setReportId(Number(e.target.value))}>{reports.map(item => <option key={item.reportId} value={item.reportId}>Report #{item.reportId} · {item.rangeStart} – {item.rangeEnd}</option>)}</select></label>}
      {report ? <>
        <div className="f07-actions"><span className="f07-status">{report.simulated ? 'SIMULATED' : 'REPORT'}</span><small className="f07-muted">{report.evaluationCount} evaluation transactions</small><small className="f07-muted" data-report-source>Source: {reportSourceLabel(report)}</small></div>
        {!currentReport && <p className="f07-warning">Historical report: A/B versions differ from the current layouts.</p>}
        <F08ReportDetails report={report} snapshotUtility={snapshotUtility} />
      </> : <div className="f07-empty"><FlaskConical size={28} /><strong>No simulation reports yet</strong><p>{merchant ? 'Choose an evaluation period after training to compare the two ready layouts.' : 'Saved simulation reports from your Merchandiser will appear here.'}</p></div>}
    </SimulationContainer>
    <F08CampaignRejectionHistory hideEmpty={embedded} collapsed={embedded} key={campaign.campaignId} campaignId={campaign.campaignId} version={campaign.version} />
  </section>;
}
