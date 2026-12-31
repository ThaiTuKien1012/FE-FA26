import { formatCount, formatVnd } from './f11.model';
import type { AnalyticsCoverage, CampaignAnalytics } from './f11.types';

const coverageLabel: Record<AnalyticsCoverage, string> = {
  COMPLETE: 'Complete',
  PARTIAL: 'Partial',
  UNAVAILABLE: 'Unavailable',
};

function ActivationHistory({ data }: { data: CampaignAnalytics }) {
  const dateTime = new Intl.DateTimeFormat('sv-SE', {
    timeZone: data.timeZone, dateStyle: 'short', timeStyle: 'medium',
  });
  return <div className="f11-analytics-section">
    <h3>Activation history</h3>
    <p className="f07-muted">Coverage: {coverageLabel[data.historyCoverage]} · {data.timeZone}</p>
    {data.historyCoverage === 'PARTIAL' && <p>Some ACTIVE periods are missing from the recorded history.</p>}
    {data.historyCoverage === 'UNAVAILABLE' && <p>Activation history is unavailable.</p>}
    {data.historyCoverage === 'COMPLETE' && data.intervals.length === 0 && <p>No ACTIVE periods recorded.</p>}
    {data.intervals.length > 0 && <div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Recorded ACTIVE periods">
      <table className="f11-table">
        <thead><tr><th scope="col">Start (inclusive)</th><th scope="col">End (exclusive)</th><th scope="col">Layout</th></tr></thead>
        <tbody>{data.intervals.map(interval => <tr key={interval.startAt}>
          <th scope="row"><time dateTime={interval.startAt}>{dateTime.format(new Date(interval.startAt))}</time></th>
          <td>{interval.endAt ? <time dateTime={interval.endAt}>{dateTime.format(new Date(interval.endAt))}</time> : 'Ongoing'}</td>
          <td>{interval.layoutId === null ? 'Unavailable' : `Layout #${interval.layoutId}`}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}

function DailyRevenue({ days, coverage, timeZone }: {
  days: CampaignAnalytics['dailyRevenue']; coverage: AnalyticsCoverage; timeZone: string;
}) {
  const maximum = days.reduce((value, day) => Math.max(value, Math.abs(day.revenue)), 1);
  const hasNegative = days.some(day => day.revenue < 0);
  return <div className="f11-analytics-section">
    <h3>Daily Store Revenue</h3>
    <p className="f07-muted">Coverage: {coverageLabel[coverage]} · {timeZone}</p>
    {coverage === 'PARTIAL' && <p>Financial records cover only part of the campaign history.</p>}
    {coverage === 'UNAVAILABLE' && <p>Daily Store revenue is unavailable.</p>}
    {coverage === 'PARTIAL' && days.length === 0 && <p>Daily Store revenue is unavailable for the full campaign history.</p>}
    {coverage === 'COMPLETE' && days.length === 0 && <p>No daily revenue records for the observed ACTIVE periods.</p>}
    {days.length > 0 && <>
      <div className="f11-revenue-scroll" tabIndex={0} role="region" aria-label="Daily Store revenue chart">
        <div className={`f11-revenue-chart${hasNegative ? ' f11-revenue-chart-negative' : ''}`}
          role="img" aria-label="Store revenue by day, with exact amounts in the table below">
          {days.map(day => <div className="f11-revenue-day" key={day.date}>
            <div className="f11-revenue-positive">
              {day.revenue >= 0 && <div className="f11-revenue-bar" style={{ height: `${day.revenue / maximum * 100}%` }} />}
            </div>
            {hasNegative && <div className="f11-revenue-negative">
              {day.revenue < 0 && <div className="f11-revenue-bar" style={{ height: `${-day.revenue / maximum * 100}%` }} />}
            </div>}
            <span>{day.date}</span>
          </div>)}
        </div>
      </div>
      <div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Daily Store revenue table">
        <table className="f11-table">
          <thead><tr><th scope="col">Store-local date</th><th scope="col">Revenue</th></tr></thead>
          <tbody>{days.map(day => <tr key={day.date}>
            <th scope="row"><time dateTime={day.date}>{day.date}</time></th><td>{formatVnd(day.revenue)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </div>;
}

function InteractionBreakdown({ rows, coverage }: {
  rows: CampaignAnalytics['interactionBreakdown']; coverage: AnalyticsCoverage;
}) {
  const maximum = rows.reduce((value, row) => Math.max(value, row.clicks, row.addToCartClicks), 1);
  return <div className="f11-analytics-section">
    <h3>Recommendation interactions</h3>
    <p className="f07-muted">Coverage: {coverageLabel[coverage]}</p>
    {coverage === 'PARTIAL' && <p>Counts cover the periods with recorded interaction data.</p>}
    {coverage === 'UNAVAILABLE' && <p>Recommendation interactions are unavailable.</p>}
    {coverage !== 'UNAVAILABLE' && rows.length === 0 && <p>No interaction breakdown for the observed ACTIVE periods.</p>}
    {rows.length > 0 && <>
      <div className="f11-legend">
        <span><span className="f11-analytics-swatch f11-interaction-click" aria-hidden="true" />Clicks</span>
        <span><span className="f11-analytics-swatch f11-interaction-cart" aria-hidden="true" />Add-to-Cart Clicks</span>
      </div>
      <div className="f11-interaction-chart" role="img"
        aria-label="Clicks and Add-to-Cart Clicks by recommendation type, with exact counts in the table below">
        {rows.map(row => <div className="f11-interaction-row" key={row.blockType}>
          <span>{row.blockType}</span>
          <div className="f11-interaction-bars">
            <div className="f11-interaction-click" style={{ width: `${row.clicks / maximum * 100}%` }} />
            <div className="f11-interaction-cart" style={{ width: `${row.addToCartClicks / maximum * 100}%` }} />
          </div>
        </div>)}
      </div>
      <div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Recommendation interactions table">
        <table className="f11-table">
          <thead><tr><th scope="col">Recommendation type</th><th scope="col">Clicks</th><th scope="col">Add-to-Cart Clicks</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.blockType}>
            <th scope="row">{row.blockType}</th><td>{formatCount(row.clicks)}</td><td>{formatCount(row.addToCartClicks)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </div>;
}

function Metric({ label, value, coverage, currency }: {
  label: string; value: number | null; coverage: AnalyticsCoverage; currency?: boolean;
}) {
  return <div>
    <dt>{label}</dt>
    <dd className={value === null ? 'f11-analytics-unavailable' : undefined}>
      {value === null ? 'Unavailable' : (currency ? formatVnd(value) : formatCount(value))}
    </dd>
    {value !== null && coverage === 'PARTIAL' && <dd className="f07-muted f11-analytics-metric-coverage">Partial coverage</dd>}
  </div>;
}

export function CampaignAnalyticsDetails({ data }: { data: CampaignAnalytics }) {
  return <div className="f11-analytics-details">
    <div className="f11-analytics-summary">
      <h3>{data.name}</h3>
      <p><strong>{data.status}</strong>{data.selectedLayoutId !== null && ` · Layout #${data.selectedLayoutId}`}</p>
    </div>
    <dl className="f11-totals f11-analytics-metrics">
      <Metric label="Store Revenue" value={data.storeRevenue} coverage={data.revenueCoverage} currency />
      <Metric label="Completed Paid Orders" value={data.completedPaidOrders} coverage={data.revenueCoverage} />
      <Metric label="Total Clicks" value={data.totalClicks} coverage={data.interactionCoverage} />
      <Metric label="Add-to-Cart Clicks" value={data.totalAddToCartClicks} coverage={data.interactionCoverage} />
    </dl>
    <p className="f07-muted">Add-to-Cart Clicks count attempts from storefront recommendations.</p>
    <ActivationHistory data={data} />
    <DailyRevenue days={data.dailyRevenue} coverage={data.revenueCoverage} timeZone={data.timeZone} />
    <InteractionBreakdown rows={data.interactionBreakdown} coverage={data.interactionCoverage} />
    {data.suggestionBreakdown?.length ? <section>
      <h3>Customer suggestions</h3>
      <p className="f07-muted">These clicks are counted separately from recommendation totals.</p>
      <table className="f11-table">
        <thead><tr><th>Section</th><th>Clicks</th><th>Add-to-Cart Clicks</th></tr></thead>
        <tbody>{data.suggestionBreakdown.map(row => <tr key={row.section}>
          <th scope="row">{row.section === 'FOR_YOU' ? 'For you' : 'Buy again'}</th>
          <td>{row.clicks}</td><td>{row.addToCartClicks}</td>
        </tr>)}</tbody>
      </table>
    </section> : <section><h3>Customer suggestions</h3><p>Not available</p></section>}
  </div>;
}
