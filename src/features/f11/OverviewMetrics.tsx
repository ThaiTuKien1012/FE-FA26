import { MousePointerClick, PackageOpen, ReceiptText, Wallet } from 'lucide-react';
import { isoDateToDisplay } from '../../utils/dateTime';
import { DashboardMetricCard } from './DashboardMetricCard';
import type { Resource } from './dashboardResources';
import type { f11Api } from './f11.api';
import { formatCount, formatVnd } from './f11.model';
import type { useActiveCampaignAnalytics } from './useActiveCampaignAnalytics';

type Current = ReturnType<typeof useActiveCampaignAnalytics>;
type Batches = Resource<Awaited<ReturnType<typeof f11Api.dueBatches>>>;

function campaignStatus({ layout, campaign, analytics }: Current) {
  if (layout.error) return 'error';
  if (!layout.settled) return 'loading';
  if (!campaign) return 'empty';
  if (analytics.error) return 'error';
  return analytics.settled ? 'ready' : 'loading';
}

export function OverviewMetrics({ current, push }: { current: Current; push: Batches }) {
  const status = campaignStatus(current);
  const scope = status === 'empty' ? 'No active campaign' : 'Active campaign';
  const shared = { status, scope, emptyLabel: '—' } as const;
  const metrics = current.metrics;
  const clicksPartial = status === 'ready' && metrics?.interactionCoverage === 'PARTIAL' && metrics.clicks != null;
  const date = isoDateToDisplay(push.data?.asOfDate).replaceAll('/', '-');
  return <div className="f11-kpis">
    <DashboardMetricCard {...shared} title="Store Revenue" icon={Wallet} variant="revenue" unit="VND"
      value={metrics?.revenue == null ? undefined : formatVnd(metrics.revenue).replace(/\s*₫$/, '')} />
    <DashboardMetricCard {...shared} title="Completed Paid Orders" icon={ReceiptText} variant="orders"
      value={metrics?.orders == null ? undefined : formatCount(metrics.orders)} />
    <DashboardMetricCard {...shared} title="Recommendation Clicks" icon={MousePointerClick} variant="clicks"
      status={clicksPartial ? 'partial' : status} value={metrics?.clicks == null ? undefined : formatCount(metrics.clicks)} />
    <DashboardMetricCard title="Batches to Prioritize" icon={PackageOpen} variant="inventory"
      status={push.error ? 'error' : push.settled ? 'ready' : 'loading'}
      value={push.data?.totalElements == null ? undefined : formatCount(push.data.totalElements)}
      scope={date ? 'Store · ' + date : 'Store'}
      help="Sellable batches that have reached their Push Day. Push Day is separate from the expiry date." />
  </div>;
}
