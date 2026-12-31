import { useId } from 'react';
import { Info, type LucideIcon } from 'lucide-react';

type MetricProps = {
  title: string;
  icon: LucideIcon;
  variant: 'revenue' | 'orders' | 'clicks' | 'inventory';
  status: 'ready' | 'partial' | 'unavailable' | 'loading' | 'error' | 'empty';
  value?: string | number | null;
  emptyLabel?: string;
  unit?: string;
  scope?: string;
  help?: string;
};

export function DashboardMetricCard({ title, icon: Icon, variant, status, value, emptyLabel = 'No data', unit, scope, help }: MetricProps) {
  const helpId = useId();
  const hasValue = (status === 'ready' || status === 'partial') && value != null;
  const fallback = status === 'error' ? 'Unable to load' : status === 'empty' ? emptyLabel : '—';
  return <article className="f11-kpi f11-metric" data-variant={variant} data-long-value={hasValue && String(value).length > 12 || undefined} aria-busy={status === 'loading'}>
    <header>
      <span className="f11-metric-icon"><Icon size={18} aria-hidden="true" /></span>
      <h2>{title}</h2>
      {help && <span className="f11-info"><button type="button" aria-label={title + ' information'} aria-describedby={helpId}><Info size={14} aria-hidden="true" /></button><span role="tooltip" id={helpId}>{help}</span></span>}
    </header>
    {status === 'loading' ? <span className="f11-metric-skeleton" role="status"><span className="sr-only">Loading</span></span>
      : <div className="f11-card-value"><strong>{hasValue ? value : fallback}</strong>{hasValue && unit && <small>{unit}</small>}</div>}
    <footer>{!hasValue && fallback === '—' && status !== 'loading' && status !== 'empty' && <span>Unavailable</span>}
      {status === 'partial' && hasValue && <span>Partial</span>}{scope}</footer>
  </article>;
}
