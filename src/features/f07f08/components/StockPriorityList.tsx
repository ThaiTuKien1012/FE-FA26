import type { F02Product } from '../../store/store.api';
import { F06ProductImage } from '../../f06/components/F06ProductImage';
import type { StockSuggestion } from '../f07f08.api';
import { formatUtility } from '../f07.designer';

/** Products without an expiry date that the Merchandiser wants to sell first. Read-only: no layout section holds them yet. */
export function StockPriorityList({ total, rows, details, images = {} }: {
  total: number; rows: StockSuggestion[];
  details: Record<number, F02Product>; images?: Record<number, string>;
}) {
  if (!total) return null;
  return <section className="f07-source-section" aria-label="Stock Priority">
    <div className="f07-source-heading"><div><h3>Stock Priority</h3></div><span>{total} {total === 1 ? 'product' : 'products'}</span></div>
    <p className="f07-library-help">For reference only. Layout A has no section for these products yet.</p>
    <div className="f07-library-list">{rows.map(row => <article className="f07-library-card" key={row.productId}>
      <div className="f07-product"><div className="f07-pack"><F06ProductImage compactFallback id={row.productId} name={row.productName}
        imageUrl={details[row.productId]?.imageUrl ?? images[row.productId]} /></div>
        <div><strong>{row.productName}</strong><small>{details[row.productId]?.sku || `#${row.productId}`}</small></div></div>
      <small>{`Rank #${row.position} · Stock priority ${formatUtility(row.stockPriority)} · ${row.sellableQuantity} sellable ${row.sellableQuantity === 1 ? 'unit' : 'units'}`}</small>
    </article>)}</div>
    {!rows.length && <p className="f07-muted">No matching products.</p>}
  </section>;
}
