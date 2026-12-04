import type { LayoutView } from '../f07f08.api';
import { formatUtility } from '../f07.designer';
import { formatPriorityCoverage, HUIM_UTILITY_DEFINITION } from '../f08.simulation';

interface Props {
  a: LayoutView;
  b: LayoutView | null;
  dirtyB: boolean;
  distinctProductsB?: number;
}

/** Current layout scores. Frozen reports render their independently saved measures. */
export function F07LayoutScores({ a, b, dirtyB, distinctProductsB }: Props) {
  if (a.source != null || b?.source != null || b == null) {
    return <>
      <div className="f07-score-grid">
        <div className="f07-score">
          <span>Layout A</span>
          <strong>{a.distinctProductCount ?? new Set(a.placements.map(row => row.productId)).size}</strong>
          <small>Distinct products · {a.placementCount ?? a.placements.length} placements</small>
        </div>
        {b && <div className="f07-score">
          <span>Layout B · weighted utility (HUIM)</span>
          <strong>{dirtyB ? 'Unsaved changes' : formatUtility(b.weightedUtilityScore)}</strong>
          <small>{distinctProductsB ?? b.distinctProductCount ?? new Set(b.placements.map(row => row.productId)).size} distinct products</small>
          {!dirtyB && <>
            <small>Evaluated HUIM products: {b.evaluatedHuimProductCount ?? 'N/A'}</small>
            {b.evaluatedHuimProductCount === 0 && <small>{b.weightedUtilityExplanation || 'No HUIM products are evaluated.'}</small>}
          </>}
        </div>}
      </div>
      {b && <p className="f07-score-note">{HUIM_UTILITY_DEFINITION}</p>}
    </>;
  }
  const difference = b.weightedUtilityScore !== null && b.equalSizeBaselineScore !== null
    ? b.weightedUtilityScore - b.equalSizeBaselineScore : null;
  return <>
    <div className="f07-score-grid">
      <div className="f07-score"><span>Layout A · baseline</span><strong>{formatUtility(a.weightedUtilityScore)}</strong><small>{a.placements.length} products · read-only</small><small>Priority coverage {formatPriorityCoverage(a.priorityCoverage, a.priorityCoverageDenominator)} · {a.priorityCoverageDenominator} products</small></div>
      <div className="f07-score"><span>Layout B · weighted utility</span><strong>{dirtyB ? 'Unsaved changes' : formatUtility(b.weightedUtilityScore)}</strong><small>{distinctProductsB ?? b.distinctProductCount ?? new Set(b.placements.map(row => row.productId)).size} distinct products</small>{!dirtyB && <small>Priority coverage {formatPriorityCoverage(b.priorityCoverage, b.priorityCoverageDenominator)} · {b.priorityCoverageDenominator} products</small>}</div>
      <div className="f07-score f07-score-accent"><span>Difference vs equal-size A</span><strong>{dirtyB ? 'Save to compare' : `${difference !== null && difference > 0 ? '+' : ''}${formatUtility(difference)}`}</strong><small>{dirtyB ? 'Scores update after saving your layout.' : `Compared with A’s first ${b.equalSizeProductCount ?? '—'} products`}</small></div>
    </div>
    <p className="f07-score-note">Utility score from the selected snapshot</p>
  </>;
}
