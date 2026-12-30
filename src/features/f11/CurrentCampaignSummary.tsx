import { ArrowRight } from 'lucide-react';
import { formatDateTime, parseDateOnly } from '../../utils/dateTime';
import { Failure } from './dashboardResources';
import { formatCount } from './f11.model';
import type { useActiveCampaignAnalytics } from './useActiveCampaignAnalytics';

type Props = {
  current: ReturnType<typeof useActiveCampaignAnalytics>;
  onOpen: (id: number) => void;
};

function deployedAt(value?: string | null, timeZone?: string) {
  if (!value || !parseDateOnly(value.slice(0, 10)) || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(value)) return 'Unavailable';
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return 'Unavailable';
  const storeZone = 'Asia/Ho_Chi_Minh';
  let display;
  try {
    display = formatDateTime(instant, timeZone || storeZone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    display = formatDateTime(instant, storeZone);
  }
  return display.replaceAll('/', '-').replace(' ', ' · ');
}

export function CurrentCampaignSummary({ current, onOpen }: Props) {
  const { campaign, layout, appliedLayout, analytics, metrics, data } = current;
  const active = layout.settled && !layout.error && campaign?.status === 'ACTIVE' ? campaign : null;
  const role = appliedLayout?.campaignId === active?.campaignId ? appliedLayout?.role : null;
  const clicks = metrics?.addToCartClicks;
  return <section className="f11-panel f11-summary" aria-label="Current Campaign">
    <header>
      <h2>Current Campaign</h2>
      {active && <span>Active</span>}
    </header>
    {layout.error ? <Failure error={layout.error} retry={layout.retry} />
      : !layout.settled ? <p role="status">Loading current campaign…</p>
      : !active ? <p role="status">No active campaign.</p>
      : <>
        <h3>{active.name}</h3>
        <dl>
          <div><dt>Applied layout</dt><dd>{role === 'A' || role === 'B' ? 'Layout ' + role : 'Unavailable'}</dd></div>
          <div><dt>Deployed</dt><dd>{deployedAt(active.activatedAt, data?.timeZone)}</dd></div>
          <div><dt>Add-to-cart clicks</dt><dd>
            {analytics.loading ? <span className="f11-summary-loading" role="status">
              <span className="sr-only">Loading campaign analytics…</span>
            </span> : clicks == null ? 'Unavailable' : <>
              {formatCount(clicks)}
              {metrics?.interactionCoverage === 'PARTIAL' && <small>Partial</small>}
            </>}
          </dd></div>
        </dl>
        {!!analytics.error && <Failure error={analytics.error} retry={analytics.retry} />}
        <button type="button" className="f11-summary-open" onClick={() => onOpen(active.campaignId)}>
          View campaign <ArrowRight size={16} aria-hidden="true" />
        </button>
      </>}
  </section>;
}
