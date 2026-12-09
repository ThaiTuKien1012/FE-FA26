import type { LayoutView } from '../f07f08.api';
import { formatUtility } from '../f07.designer';
import { formatPriorityCoverage } from '../f08.simulation';

interface Props {
  a: LayoutView;
  b: LayoutView | null;
  dirtyB: boolean;
  distinctProductsB?: number;
}

export function F07LayoutScores({ a, b, dirtyB, distinctProductsB }: Props) {
  const aCount = a.distinctProductCount ?? new Set(a.placements.map(row => row.productId)).size;
  const bCount = b ? distinctProductsB ?? b.distinctProductCount ?? new Set(b.placements.map(row => row.productId)).size : 0;
  const difference = b?.weightedUtilityScore != null && b.equalSizeBaselineScore != null
    ? b.weightedUtilityScore - b.equalSizeBaselineScore : null;

  return <section className="f07-layout-overview" aria-label="Layout overview">
    <div className="f07-layout-counts">
      <div><span>Layout A</span><strong>{aCount} products</strong></div>
      {b && <div><span>Layout B</span><strong>{bCount} products</strong></div>}
    </div>
    <details className="f07-layout-metrics">
      <summary>View layout scores</summary>
      <div className="f07-layout-metric-list">
        <p><span>Layout A utility</span><strong>{formatUtility(a.weightedUtilityScore)}</strong></p>
        {b && <p><span>Layout B utility</span><strong>{dirtyB ? 'Save to update' : formatUtility(b.weightedUtilityScore)}</strong></p>}
        {b && a.source == null && b.source == null && <p><span>Difference vs A</span><strong>{dirtyB ? 'Save to compare' : formatUtility(difference)}</strong></p>}
        {b && a.source != null && <p><span>Evaluated products</span><strong>{b.evaluatedHuimProductCount ?? '—'}</strong></p>}
        {a.source == null && <p><span>Layout A priority coverage</span><strong>{formatPriorityCoverage(a.priorityCoverage, a.priorityCoverageDenominator)}</strong></p>}
      </div>
    </details>
  </section>;
}
