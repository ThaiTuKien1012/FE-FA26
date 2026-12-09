import { isMerchandiser } from '../../../utils/merchandiserCopy';
import type { CampaignReport, Metric } from '../f07f08.api';
import { formatUtility } from '../f07.designer';
import { comparisonLabel, formatPriorityCoverage, HUIM_UTILITY_DEFINITION, savedLayoutReportMetrics } from '../f08.simulation';
const rate = (metric?: Metric) => metric?.rate == null ? 'N/A' : new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 2 }).format(metric.rate);

/** Read-only frozen report view shared by F08 and the Store dashboard. */
export function F08ReportDetails({ report, snapshotUtility }: {
  report: CampaignReport;
  snapshotUtility?: { A: number | null; B: number | null };
}) {
  const phase3 = report.algorithmVersion === 'OFFLINE_REPLAY_V5';
  const { layoutBPlacementCount, layoutBDistinctProductCount, baselineProductsCompared } = report.assumptions;
  return <>
    {phase3 && <p className="f07-muted">{comparisonLabel(report)} This replay measures fit to historical purchases.</p>}
    <div className="f07-metric-grid">{report.layouts.map(row => {
      const saved = phase3 ? savedLayoutReportMetrics(report.assumptions, row.role) : null;
      return <div key={row.layoutId} className="f07-report-layout">
        <h3>Layout {row.role} {!isMerchandiser() && <small>v{row.layoutVersion}</small>}</h3>
        <dl>
          {saved && <>
            <dt>Placements</dt><dd>{saved.placements ?? 'N/A'}</dd>
            <dt>Distinct products</dt><dd>{saved.distinctProducts ?? 'N/A'}</dd>
          </>}
          {!phase3 && row.role === 'B' && typeof layoutBPlacementCount === 'number' && typeof layoutBDistinctProductCount === 'number' &&
            <><dt>Placements</dt><dd>{layoutBPlacementCount}</dd><dt>Distinct products</dt><dd>{layoutBDistinctProductCount}</dd></>}
          {!phase3 && row.role === 'A' && typeof baselineProductsCompared === 'number' && <><dt>Distinct products compared</dt><dd>{baselineProductsCompared}</dd></>}
          {phase3 && <><dt>Historical hits</dt><dd>{row.hitRate.numerator} / {row.hitRate.denominator}</dd></>}
          <dt>Hit rate</dt><dd>{rate(row.hitRate)}</dd>
          <dt>Bundle conversion</dt><dd>{rate(row.bundleConversion)}</dd>
          {!phase3 && <><dt>Weighted utility (snapshot)</dt><dd>{formatUtility(snapshotUtility?.[row.role])}</dd></>}
          {saved && row.role === 'B' && <>
            <dt>Weighted utility (HUIM)</dt><dd>{formatUtility(saved.weightedUtility)}</dd>
            <dt>Evaluated HUIM products</dt><dd>{saved.evaluatedHuimProducts ?? 'N/A'}</dd>
          </>}
          {phase3 ? <>
            <dt>Captured base utility</dt><dd>{formatUtility(row.capturedUtility.numerator)}</dd>
            <dt>Captured base utility rate</dt><dd>{rate(row.capturedUtility)}</dd>
          </> : <><dt>Captured utility</dt><dd>{rate(row.capturedUtility)}</dd></>}
          <dt>Priority coverage</dt><dd>{formatPriorityCoverage(row.priorityCoverage, row.priorityCoverageDenominator)}{row.priorityCoverageDenominator != null && ` · ${row.priorityCoverageDenominator} products`}</dd>
        </dl>
        {saved && row.role === 'B' && <div className="f07-muted">
          <p>{HUIM_UTILITY_DEFINITION}</p>
          {saved.evaluatedHuimProducts === 0 && <p>{saved.weightedUtilityExplanation || 'No HUIM products are evaluated.'}</p>}
        </div>}
      </div>;
    })}</div>
    <details className="f07-report-details">
      <summary>Dataset &amp; comparison details</summary>
      <p>{comparisonLabel(report)}</p>
      <p>Report #{report.reportId} · {report.rangeStart} – {report.rangeEnd}</p>
      {!isMerchandiser() && <><p>Dataset hash: {report.datasetHash}</p><pre>{JSON.stringify(report.assumptions, null, 2)}</pre></>}
      <p>N/A means the metric is unavailable or has a zero denominator. {!phase3 && 'Snapshot utility scores are shown when the report’s layout revisions are available. '}Priority coverage is unavailable when historical priority data is missing.</p>
    </details>
  </>;
}
