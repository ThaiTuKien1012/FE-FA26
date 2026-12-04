import { Info } from 'lucide-react';
import type { CampaignReport } from '../f07f08/f07f08.api';
import { comparisonLabel } from '../f07f08/f08.simulation';
import { formatCount, formatScore, formatUtilityDate } from './f11.model';

type SavedLayout = CampaignReport['layouts'][number];
type SavedMetric = { numerator?: number | null; denominator?: number | null; rate: number | null };
const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 8 });
const metrics: Array<{ label: string; help: string; read: (layout: SavedLayout) => SavedMetric | undefined }> = [
  { label: 'Hit rate', help: 'Share of evaluation transactions containing at least one product shown in the layout.', read: layout => layout.hitRate },
  { label: 'Bundle conversion', help: 'Share of evaluation transactions in the offline replay that contained all products from a layout bundle. This measures historical co-purchase.', read: layout => layout.bundleConversion },
  { label: 'Captured utility', help: 'Share of historical Base Utility from products shown in the layout. It measures neither revenue nor the F03 Weighted Utility Score.', read: layout => layout.capturedUtility },
  { label: 'Priority coverage', help: 'Share of distinct displayed products with a frozen snapshot priority weight above one.', read: layout => ({ rate: layout.priorityCoverage, denominator: layout.priorityCoverageDenominator }) },
];

function MetricValue({ metric }: { metric?: SavedMetric }) {
  const rate = metric?.rate;
  const denominator = metric?.denominator;
  const available = rate != null && Number.isFinite(rate) && denominator != null && denominator !== 0;
  const showBar = available && rate >= 0 && rate <= 1 && denominator > 0;
  return <div className="f11-metric-value">
    <strong>{available ? percent.format(rate) : 'N/A'}</strong>
    {metric?.numerator != null && denominator != null && <small>{formatScore(metric.numerator)} / {formatScore(denominator)}</small>}
    {metric?.numerator == null && denominator != null && <small>{formatCount(denominator)} displayed products</small>}
    {showBar && <div className="f11-metric-track" aria-hidden="true"><span style={{ width: rate * 100 + '%' }} /></div>}
  </div>;
}

export function SimulationReport({ report }: { report: CampaignReport }) {
  const layouts = [...report.layouts].sort((a, b) => a.role.localeCompare(b.role));
  return <>
    <dl className="f11-utility-meta f11-report-meta">
      <div><dt>Report created</dt><dd>{formatUtilityDate(report.createdAt, true)}</dd></div>
      <div><dt>Evaluation period</dt><dd>{formatUtilityDate(report.rangeStart)} – {formatUtilityDate(report.rangeEnd)}</dd></div>
      <div><dt>Transactions evaluated</dt><dd>{formatCount(report.evaluationCount)}</dd></div>
    </dl>
    <p className={report.assumptions.nExceedsBaseline === true ? 'f11-warning' : 'f11-muted'}>{comparisonLabel(report)}</p>
    <div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Saved layout metrics">
      <table className="f11-table f11-simulation-table">
        <thead><tr><th scope="col">Metric</th>{layouts.map(layout => <th key={layout.layoutId} scope="col">Layout {layout.role}
          <small>Revision {layout.layoutVersion}</small></th>)}</tr></thead>
        <tbody>{metrics.map(metric => <tr key={metric.label}>
          <th scope="row">{metric.label} <span className="f11-info">
            <button type="button" aria-label={metric.help}><Info size={14} aria-hidden="true" /></button><span role="tooltip">{metric.help}</span>
          </span></th>
          {layouts.map(layout => <td key={layout.layoutId}><MetricValue metric={metric.read(layout)} /></td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="f11-muted">N/A indicates a missing rate or denominator.</p>
  </>;
}
