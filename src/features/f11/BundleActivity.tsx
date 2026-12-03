import { formatCount } from './f11.model';
import type { BundleAdditions } from './f11.types';

// A data table keeps all days, origin labels and zeros readable without color or hover.
export function BundleActivity({ data, compact = false }: { data: BundleAdditions; compact?: boolean }) {
  const maximum = Math.max(1, ...data.days.flatMap(day => [day.addActionsByOrigin.MINED, day.addActionsByOrigin.MANUAL]));
  const points = (origin: 'MINED' | 'MANUAL') => data.days.map((day, index) => `${50 + index * 700 / Math.max(1, data.days.length - 1)},${170 - 140 * day.addActionsByOrigin[origin] / maximum}`).join(' ');
  return <>
    <p className="f11-muted">{data.from} – {data.to} · {data.timeZone}</p>
    {!compact && <dl className="f11-totals">
      <div><dt>Bundle add actions</dt><dd>{formatCount(data.totalAddActions)}</dd></div>
      <div><dt>Recommended bundle adds</dt><dd>{formatCount(data.addActionsByOrigin.MINED)}</dd></div>
      <div><dt>Manual bundle adds</dt><dd>{formatCount(data.addActionsByOrigin.MANUAL)}</dd></div>
      <div><dt>Product units actually added</dt><dd>{formatCount(data.totalAddedProductUnits)}</dd></div>
    </dl>}
    {data.totalAddActions === 0 && <p role="status">No bundle additions in this period.</p>}
    <div className="f11-legend"><span>Recommended bundles — solid line</span><span>Manual bundles — dashed line</span></div>
    <svg className="f11-chart" viewBox="0 0 800 210" role="img" aria-label="Daily bundle adds by source. Exact values are available for each day.">
      <title>Bundle additions by origin</title>
      <path d="M50 25V170H750" fill="none" stroke="#75827a" />
      <text x="42" y="34" textAnchor="end" fontSize="12">{formatCount(maximum)}</text><text x="42" y="174" textAnchor="end" fontSize="12">0</text>
      <polyline points={points('MINED')} fill="none" stroke="#315b48" strokeWidth="3" />
      <polyline points={points('MANUAL')} fill="none" stroke="#925024" strokeWidth="3" strokeDasharray="7 5" />
      <text x="50" y="198" fontSize="12">{data.from}</text><text x="750" y="198" textAnchor="end" fontSize="12">{data.to}</text>
      {data.days.map((day, index) => <rect key={day.date} x={44 + index * 700 / Math.max(1, data.days.length - 1)}
        y="25" width={Math.min(18, 700 / Math.max(1, data.days.length))} height="145" fill="transparent">
        <title>{day.date + ': Recommended bundles ' + formatCount(day.addActionsByOrigin.MINED) + ', Manual bundles ' + formatCount(day.addActionsByOrigin.MANUAL)}</title>
      </rect>)}
    </svg>
    {compact && <dl className="f11-source-totals"><div><dt>Recommended bundle adds</dt><dd>{formatCount(data.addActionsByOrigin.MINED)}</dd></div><div><dt>Manual bundle adds</dt><dd>{formatCount(data.addActionsByOrigin.MANUAL)}</dd></div></dl>}
    {(!compact || data.days.length > 0) && <details open={!compact}><summary>Daily counts</summary><div className="f11-table-scroll" tabIndex={0} role="region" aria-label="Daily bundle additions">
      <table className="f11-table"><caption>Successful bundle adds by Store-local day</caption><thead><tr><th scope="col">Day</th><th scope="col">Recommended bundle adds</th><th scope="col">Manual bundle adds</th><th scope="col">Units added</th></tr></thead>
        <tbody>{data.days.map(day => <tr key={day.date}><th scope="row">{day.date}</th><td>{formatCount(day.addActionsByOrigin.MINED)}</td><td>{formatCount(day.addActionsByOrigin.MANUAL)}</td><td>{formatCount(day.addedProductUnits)}</td></tr>)}</tbody>
      </table>
    </div></details>}
  </>;
}
