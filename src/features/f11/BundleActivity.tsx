import { useRef, useState } from 'react';
import { OverviewKpi } from './OverviewAnalytics';
import { formatCount, formatUtilityDate } from './f11.model';
import type { BundleAdditions } from './f11.types';

type BundleDay = BundleAdditions['days'][number];
const sources = ['MINED', 'MANUAL'] as const;
const percentage = (value: number) => value + '%';

function ActivityChart({ days }: { days: BundleDay[] }) {
  const [active, setActive] = useState<number>();
  const targets = useRef<Array<HTMLButtonElement | null>>([]);
  const maximum = Math.max(1, ...days.flatMap(day => sources.map(source => day.addActionsByOrigin[source])));
  const step = Math.ceil(maximum / 4);
  const top = step * Math.min(4, Math.ceil(maximum / step));
  const ticks = Array.from({ length: top / step + 1 }, (_, index) => top - index * step);
  const x = (index: number) => days.length === 1 ? 50 : 2 + 96 * index / (days.length - 1);
  const y = (count: number) => 5 + 90 * (1 - count / top);
  const labels = [...new Set([0, Math.floor((days.length - 1) / 2), days.length - 1])];
  const day = active === undefined ? undefined : days[active];

  return <section className="f11-panel f11-bundle-chart" aria-label="Bundle Activity Over Time">
    <h2>Bundle Activity Over Time</h2>
    <p className="f11-muted">Successful adds per day · Store local time</p>
    <ul className="f11-legend"><li><span className="f11-bundle-key" />Recommended bundles</li><li><span className="f11-bundle-key is-manual" />Manual bundles</li></ul>
    {days.length > 0 && <div className="f11-bundle-graph">
      <div className="f11-bundle-ticks" aria-hidden="true">
        {ticks.map(tick => <span key={tick} style={{ top: percentage(y(tick)) }}>{formatCount(tick)}</span>)}
      </div>
      <div className="f11-bundle-plot" role="group" aria-label="Daily bundle adds. Use left and right arrows to read each day.">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {ticks.map(tick => <line key={tick} x1="0" x2="100" y1={y(tick)} y2={y(tick)} className="f11-bundle-gridline" vectorEffect="non-scaling-stroke" />)}
          {days.length > 1 && sources.map(source => <polyline key={source}
            points={days.map((entry, index) => x(index) + ',' + y(entry.addActionsByOrigin[source])).join(' ')}
            className={'f11-bundle-line ' + (source === 'MANUAL' ? 'is-manual' : '')} vectorEffect="non-scaling-stroke" />)}
        </svg>
        {days.length === 1 && sources.map(source => <span key={source} className={'f11-bundle-dot ' + (source === 'MANUAL' ? 'is-manual' : '')}
          style={{ left: '50%', top: percentage(y(days[0].addActionsByOrigin[source])) }} />)}
        {day && active !== undefined && <span className="f11-bundle-crosshair" style={{ left: percentage(x(active)) }} aria-hidden="true" />}
        {days.map((entry, index) => {
          const left = index === 0 ? 0 : (x(index - 1) + x(index)) / 2;
          const right = index === days.length - 1 ? 100 : (x(index) + x(index + 1)) / 2;
          return <button key={entry.date} type="button" className="f11-bundle-hit"
            ref={node => { targets.current[index] = node; }}
            style={{ left: percentage(left), width: percentage(right - left) }}
            tabIndex={index === (active ?? 0) ? 0 : -1}
            aria-label={formatUtilityDate(entry.date) + ': Recommended bundles ' + formatCount(entry.addActionsByOrigin.MINED) + ', Manual bundles ' + formatCount(entry.addActionsByOrigin.MANUAL)}
            onPointerEnter={() => setActive(index)} onPointerLeave={event => { if (document.activeElement !== event.currentTarget) setActive(undefined); }}
            onFocus={() => setActive(index)} onBlur={() => setActive(undefined)} onClick={() => setActive(index)}
            onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              targets.current[index + (event.key === 'ArrowLeft' ? -1 : 1)]?.focus();
            }} />;
        })}
        {day && <div className="f11-bundle-tooltip" aria-hidden="true">
          <strong>{formatUtilityDate(day.date)}</strong>
          <span>Recommended bundles: {formatCount(day.addActionsByOrigin.MINED)}</span>
          <span>Manual bundles: {formatCount(day.addActionsByOrigin.MANUAL)}</span>
        </div>}
      </div>
      <div className="f11-bundle-date-ticks" aria-hidden="true">
        {labels.map(index => <span key={days[index].date}>{formatUtilityDate(days[index].date)}</span>)}
      </div>
    </div>}
    <p className="f11-muted">Cart additions reflect customer engagement, not completed purchases.</p>
  </section>;
}

function DailyBreakdown({ days, expanded, onToggle }: { days: BundleDay[]; expanded: boolean; onToggle: (open: boolean) => void }) {
  return <details className="f11-panel f11-bundle-breakdown" open={expanded} onToggle={event => onToggle(event.currentTarget.open)}>
    <summary>Daily breakdown</summary>
    <div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Daily bundle additions">
      <table className="f11-table" role="table"><thead role="rowgroup"><tr role="row">
        {['Date', 'Recommended Bundle Adds', 'Manual Bundle Adds', 'Total Adds', 'Product Units Added'].map(label => <th key={label} scope="col" role="columnheader">{label}</th>)}
      </tr></thead>
        <tbody role="rowgroup">{[...days].reverse().map(day => <tr key={day.date} role="row">
          <th scope="row" role="rowheader"><time dateTime={day.date}>{formatUtilityDate(day.date)}</time></th>
          <td role="cell" data-label="Recommended Bundle Adds">{formatCount(day.addActionsByOrigin.MINED)}</td>
          <td role="cell" data-label="Manual Bundle Adds">{formatCount(day.addActionsByOrigin.MANUAL)}</td>
          <td role="cell" data-label="Total Adds">{formatCount(day.addActionsByOrigin.MINED + day.addActionsByOrigin.MANUAL)}</td>
          <td role="cell" data-label="Product Units Added">{formatCount(day.addedProductUnits)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

export function BundleActivity({ data }: { data?: BundleAdditions }) {
  const [expanded, setExpanded] = useState(true);
  const days = data ? [...data.days].sort((a, b) => a.date.localeCompare(b.date)) : [];
  const count = (value?: number) => value === undefined ? undefined : formatCount(value);
  return <>
    <div className="f11-kpis">
      <OverviewKpi title="Bundle Adds to Cart" value={count(data?.totalAddActions)} help="Successful bundle add events. Adding the same bundle again can count as another event." />
      <OverviewKpi title="Product Units Added" value={count(data?.totalAddedProductUnits)} help="Product units actually added through successful bundle events." />
      <OverviewKpi title="Recommended Bundle Adds" value={count(data?.addActionsByOrigin.MINED)} help="Successful adds of recommended bundles." />
      <OverviewKpi title="Manual Bundle Adds" value={count(data?.addActionsByOrigin.MANUAL)} help="Successful adds of manually created bundles." />
    </div>
    {data && <>
      {data.totalAddActions === 0 && <p className="f11-muted" role="status">No bundle additions in this period.</p>}
      <ActivityChart days={days} />
      <DailyBreakdown days={days} expanded={expanded} onToggle={setExpanded} />
    </>}
  </>;
}
