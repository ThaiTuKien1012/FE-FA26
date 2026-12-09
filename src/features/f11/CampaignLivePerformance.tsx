import { useState } from 'react';
import { AnalyticsStatus, OverviewKpi, RevenueOverview, type RevenueState } from './OverviewAnalytics';
import { formatCount, formatVnd } from './f11.model';

type ProductPerformanceRow = { productId: number; name: string; clicks: number; unitsSold: number; revenue: number };
type SortField = 'clicks' | 'unitsSold' | 'revenue';
type Comparison = {
  before: number | null;
  during: number | null;
  /** The analytics adapter must confirm equal windows, scope and accounting rules. */
  comparable: boolean;
};
export type LiveCampaignState = Exclude<RevenueState, { status: 'ready' }> | { status: 'ready'; data: {
  revenue: number; paidOrders: number; unitsSold: number; productClicks: number;
  days: Extract<RevenueState, { status: 'ready' }>['data']['days'];
  products: readonly ProductPerformanceRow[];
  comparison?: Comparison;
} };

const unavailable: LiveCampaignState = { status: 'unavailable' };
const changeFormat = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 2 });
const productColumns = { clicks: 'Clicks', unitsSold: 'Units Sold', revenue: 'Revenue' } as const;

function RevenueComparison({ performance }: { performance: LiveCampaignState }) {
  const comparison = performance.status === 'ready' ? performance.data.comparison : undefined;
  const before = comparison?.before;
  const during = comparison?.during;
  const change = comparison?.comparable && before != null && before > 0 && during != null ? (during - before) / before : null;
  return <section className="f11-panel" aria-label="Revenue Comparison">
    <h2>Revenue Comparison</h2>
    <dl className="f11-campaign-metrics">
      <div><dt>Before Campaign</dt><dd>{before == null ? '—' : formatVnd(before)}</dd></div>
      <div><dt>During Campaign</dt><dd>{during == null ? '—' : formatVnd(during)}</dd></div>
    </dl>
    {comparison ? <p>Change: {change == null || !Number.isFinite(change) ? 'N/A' : changeFormat.format(change)}</p>
      : <AnalyticsStatus status={performance.status} empty="No comparable revenue periods are available." />}
  </section>;
}

function ProductPerformance({ performance }: { performance: LiveCampaignState }) {
  const [sort, setSort] = useState<SortField>('revenue');
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(0);
  const products = performance.status === 'ready' ? performance.data.products : [];
  const pageSize = 5;
  const lastPage = Math.max(0, Math.ceil(products.length / pageSize) - 1);
  const current = Math.min(page, lastPage);
  const rows = [...products].sort((a, b) => (ascending ? 1 : -1) * (a[sort] - b[sort]) || a.productId - b.productId)
    .slice(current * pageSize, (current + 1) * pageSize);
  return <section className="f11-panel" aria-label="Product Performance">
    <h2>Product Performance</h2>
    <div className="f11-table-scroll" role="region" aria-label="Campaign product totals" tabIndex={0}>
      <table className="f11-table f11-product-performance"><thead><tr><th scope="col">Product</th>
        {(Object.entries(productColumns) as [SortField, string][]).map(([field, label]) =>
          <th scope="col" key={field} aria-sort={products.length && sort === field ? ascending ? 'ascending' : 'descending' : undefined}>
            <button type="button" disabled={!products.length} onClick={() => {
              setAscending(sort === field && !ascending); setSort(field); setPage(0);
            }}>{label}{products.length > 0 && sort === field && <span aria-hidden="true">{ascending ? ' ↑' : ' ↓'}</span>}</button>
          </th>)}
      </tr></thead>
        <tbody>{rows.map(row => <tr key={row.productId}><th scope="row">{row.name}</th>
          <td>{formatCount(row.clicks)}</td><td>{formatCount(row.unitsSold)}</td><td>{formatVnd(row.revenue)}</td></tr>)}</tbody>
      </table>
    </div>
    {products.length === 0 && <AnalyticsStatus status={performance.status} empty="No product activity recorded for this campaign." />}
    {lastPage > 0 && <div className="f11-actions f11-pagination">
      <button type="button" className="f11-button" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous products</button>
      <span>Page {current + 1} of {lastPage + 1}</span>
      <button type="button" className="f11-button" disabled={current === lastPage} onClick={() => setPage(current + 1)}>Next products</button>
    </div>}
  </section>;
}

export function CampaignLivePerformance({ deployed, performance = unavailable }: { deployed: boolean; performance?: LiveCampaignState }) {
  const data = performance.status === 'ready' ? performance.data : undefined;
  return <div className="f11-live-performance">
    {!deployed && <p className="f11-muted">No deployment has been recorded for this campaign.</p>}
    <div className="f11-kpis">
      <OverviewKpi title="Revenue During Campaign" value={data && formatVnd(data.revenue)} help="Revenue attributed to the campaign during its deployment." />
      <OverviewKpi title="Paid Orders" value={data && formatCount(data.paidOrders)} help="Number of paid orders attributed to the campaign." />
      <OverviewKpi title="Products Sold" value={data && formatCount(data.unitsSold)} help="Total product units sold, including multiple units of the same product." />
      <OverviewKpi title="Product Clicks" value={data && formatCount(data.productClicks)} help="Recorded clicks on products attributed to the campaign." />
    </div>
    {performance.status === 'unavailable' && <p className="f11-muted f11-analytics-notice">Campaign performance data are not available yet.</p>}
    <div className="f11-live-grid">
      <RevenueOverview sales={performance} title="Revenue Over Time" storeLocal />
      <RevenueComparison performance={performance} />
      <ProductPerformance performance={performance} />
    </div>
  </div>;
}
