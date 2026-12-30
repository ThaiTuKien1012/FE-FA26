import { useState } from 'react';
import { DashboardMetricCard } from './DashboardMetricCard';
import { Info, Wallet, ReceiptText, MousePointerClick } from 'lucide-react';
import { AppDatePicker } from '../../components/common/AppDatePicker';
import { defaultPeriod, formatCount, formatVnd, periodError, shiftDate } from './f11.model';
import type { Period } from './f11.types';

type SalesOverviewData = {
  revenue: number;
  paidOrders: number;
  productClicks: number;
  days: readonly { date: string; revenue: number }[];
  products: readonly { id: number; name: string; quantity: number }[];
};

export type SalesOverviewState =
  | { status: 'unavailable' | 'loading' | 'error' }
  | { status: 'ready'; data: SalesOverviewData };

export type SalesForPeriod = (period: Period) => SalesOverviewState;

export function OverviewRange({ onChange }: { onChange: (period: Period) => void }) {
  const [preset, setPreset] = useState('30');
  const [custom, setCustom] = useState(defaultPeriod);
  const today = defaultPeriod().to;
  const range = preset === 'custom' ? custom : { from: shiftDate(today, 1 - Number(preset)), to: today };
  const error = periodError(range.from, range.to);
  function updateCustom(value: Period) {
    setCustom(value);
    if (!periodError(value.from, value.to)) onChange(value);
  }
  return <div className="f11-range">
    <label className="f11-field">Date range
      <select value={preset} onChange={event => {
        const value = event.target.value;
        setPreset(value);
        if (value !== 'custom') onChange({ from: shiftDate(today, 1 - Number(value)), to: today });
        else if (!periodError(custom.from, custom.to)) onChange(custom);
      }}>
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
        <option value="90">Last 90 days</option><option value="custom">Custom range</option>
      </select>
    </label>
    {preset === 'custom' && <>
      <label className="f11-field">From<AppDatePicker aria-label="Overview from" value={custom.from} min={shiftDate(custom.to, -89)} max={custom.to} onChange={from => updateCustom({ ...custom, from })} /></label>
      <label className="f11-field">To<AppDatePicker aria-label="Overview to" value={custom.to} min={custom.from} max={shiftDate(custom.from, 89)} onChange={to => updateCustom({ ...custom, to })} /></label>
    </>}
    {error ? <p className="f11-error" role="alert">{error}</p> : <p className="f11-muted">{range.from} – {range.to} · Store local time</p>}
  </div>;
}

export function OverviewKpi({ title, value, help }: { title: string; value?: string; help: string }) {
  return <article className="f11-kpi">
    <h2>{title} <span className="f11-info"><button type="button" aria-label={help}><Info size={15} aria-hidden="true" /></button><span role="tooltip">{help}</span></span></h2>
    <strong>{value ?? '—'}</strong>
  </article>;
}

export function SalesKpis({ sales }: { sales: SalesOverviewState }) {
  const data = sales.status === 'ready' ? sales.data : undefined;
  return <>
    <DashboardMetricCard title="Total Revenue" icon={Wallet} variant="revenue" status={sales.status}
      value={data?.revenue == null ? undefined : formatVnd(data.revenue)} scope="Paid orders · selected dates" />
    <DashboardMetricCard title="Paid Orders" icon={ReceiptText} variant="orders" status={sales.status}
      value={data?.paidOrders == null ? undefined : formatCount(data.paidOrders)} scope="Selected dates" />
    <DashboardMetricCard title="Product Clicks" icon={MousePointerClick} variant="clicks" status={sales.status}
      value={data?.productClicks == null ? undefined : formatCount(data.productClicks)} scope="Selected dates" />
  </>;
}

export function AnalyticsStatus({ status, empty }: { status: SalesOverviewState['status']; empty: string }) {
  if (status === 'loading') return <p role="status">Loading analytics…</p>;
  if (status === 'error') return <p role="alert">Unable to load analytics.</p>;
  return <p className="f11-muted">{status === 'ready' ? empty : 'Analytics are not available yet.'}</p>;
}

export type RevenueState = Exclude<SalesOverviewState, { status: 'ready' }> |
  { status: 'ready'; data: Pick<SalesOverviewData, 'days'> };

export function RevenueOverview({ sales, title = 'Revenue Overview', storeLocal = false }: {
  sales: RevenueState; title?: string; storeLocal?: boolean;
}) {
  const days = sales.status === 'ready' ? [...sales.data.days].sort((a, b) => a.date.localeCompare(b.date)) : [];
  const max = Math.max(0, ...days.map(day => day.revenue));
  const min = Math.min(0, ...days.map(day => day.revenue));
  const scale = max - min || 1;
  const zero = 100 * max / scale;
  return <section className="f11-panel" aria-label={title}>
    <h2>{title}</h2>
    <p className="f11-muted">Daily revenue · VND{storeLocal && ' · Store local time'}</p>
    {days.length ? <figure className="f11-revenue">
      <div className="f11-revenue-bars" data-dense={storeLocal && days.length > 40 || undefined}>
        {days.map(day => <div key={day.date} tabIndex={0} className="f11-revenue-column" aria-label={day.date + ': ' + formatVnd(day.revenue)}>
          <span className="f11-revenue-bar" style={{
            top: Math.min(zero, 100 * (max - day.revenue) / scale) + '%',
            height: day.revenue === 0 && storeLocal ? '2px' : (100 * Math.abs(day.revenue) / scale) + '%',
          }} />
          <span className="f11-revenue-tooltip">{day.date} · {formatVnd(day.revenue)}</span>
        </div>)}
      </div>
      <figcaption><span>{days[0].date}</span><span>{days.at(-1)?.date}</span></figcaption>
    </figure> : <AnalyticsStatus status={sales.status} empty="No revenue for the selected dates." />}
  </section>;
}

export function TopSellingProducts({ sales }: { sales: SalesOverviewState }) {
  const products = sales.status === 'ready' ? [...sales.data.products].sort((a, b) => b.quantity - a.quantity).slice(0, 5) : [];
  return <section className="f11-panel" aria-label="Top-selling Products">
    <h2>Top-selling Products</h2>
    {products.length ? <ol className="f11-top-selling">{products.map((product, index) =>
      <li key={product.id}><span>{index + 1}. {product.name}</span><strong>{formatCount(product.quantity)} sold</strong></li>)}</ol>
      : <AnalyticsStatus status={sales.status} empty="No products sold during the selected dates." />}
  </section>;
}
