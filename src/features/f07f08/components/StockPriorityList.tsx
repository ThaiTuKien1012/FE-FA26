import type { ReactNode } from 'react';
import type { StockSuggestion } from '../f07f08.api';
import { formatUtility } from '../f07.designer';

/** Products without an expiry date that the Merchandiser wants to sell first. */
export function StockPriorityList({ total, rows, loaded, card }: {
  total: number; rows: StockSuggestion[]; loaded: boolean;
  card: (row: StockSuggestion, summary: string) => ReactNode;
}) {
  return <section className="f07-source-section" aria-label="Stock Priority">
    <div className="f07-source-heading"><div><h3>Stock Priority</h3></div><span>{total} {total === 1 ? 'product' : 'products'}</span></div>
    <div className="f07-library-list">{rows.map(row => card(row,
      `Rank #${row.position} · Stock priority ${formatUtility(row.stockPriority)} · ${row.sellableQuantity} sellable ${row.sellableQuantity === 1 ? 'unit' : 'units'}`))}</div>
    {loaded && !rows.length && <p className="f07-muted">No matching eligible products.</p>}
  </section>;
}
