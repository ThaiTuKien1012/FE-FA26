import { ArrowUpRight } from 'lucide-react';
import { Failure, type Resource } from './dashboardResources';
import { formatCount } from './f11.model';
import type { BundleAdditions } from './f11.types';

export type BundleResource = Resource<BundleAdditions>;

export function bundleSummary(data?: BundleAdditions) {
  if (!data || data.campaignId !== null) return null;
  const total = data.totalAddActions, units = data.totalAddedProductUnits;
  const mined = data.addActionsByOrigin?.MINED, manual = data.addActionsByOrigin?.MANUAL;
  if (![total, units, mined, manual].every(n => Number.isSafeInteger(n) && n >= 0) || mined + manual !== total) return null;
  const share = total ? mined / total : 0;
  const tenths = Math.round(share * 1000);
  return { total, units, mined, manual, share, recommendedPercent: tenths / 10, manualPercent: (1000 - tenths) / 10 };
}

export function BundleActivityOverview({ resource, onOpen }: { resource: BundleResource; onOpen: () => void }) {
  const data = bundleSummary(resource.data);
  const totalText = data && formatCount(data.total);
  const groups = totalText ? totalText.split('.') : [];
  const split = Math.ceil(groups.length / 2);
  const lines = totalText && totalText.length > 13
    ? [groups.slice(0, split).join('.') + '.', groups.slice(split).join('.')]
    : [totalText ?? ''];
  return <section className="f11-panel f11-bundle-summary" aria-label="Bundle Activity overview">
    <header><h2>Bundle Activity</h2><button type="button" onClick={onOpen}>View details <ArrowUpRight size={15} aria-hidden="true" /></button></header>
    <p>All campaigns · Last 30 days</p>
    {resource.error ? <Failure error={resource.error} retry={resource.retry} />
      : !resource.settled ? <div className="f11-bundle-loading" role="status"><span className="sr-only">Loading bundle activity…</span></div>
      : !data ? <p role="status">Bundle activity data unavailable.</p>
      : <>
        <svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label={totalText + ' bundle adds by origin'}>
          <circle cx="75" cy="75" r="64" fill="none" stroke={data.total ? '#EAB35D' : '#E6ECE8'} strokeWidth="16" />
          {data.mined > 0 && <circle cx="75" cy="75" r="64" fill="none" stroke="#37815E" strokeWidth="16"
            pathLength="100" strokeDasharray={data.share * 100 + ' 100'} transform="rotate(-90 75 75)" />}
          <g aria-hidden="true" textAnchor="middle">{lines.map((line, index) =>
            <text key={index} x="75" y={lines.length === 1 ? 75 : 61 + index * 18} fontWeight="600"
              fontSize={Math.min(29, 172 / line.length)}>{line}</text>)}
            <text x="75" y="95" fontSize="12" fill="#57665e">Bundle adds</text></g>
        </svg>
        <dl>{([['Recommended', data.mined, data.recommendedPercent], ['Manual', data.manual, data.manualPercent]] as const).map(([name,count,percent]) =>
          <div key={name}><dt>{name}</dt><dd>{formatCount(count)} · {data.total === 0 ? '—' : count > 0 && percent === 0 ? '<0.1%' : count < data.total && percent === 100 ? '>99.9%' : percent + '%'}</dd></div>)}
          <div><dt>Product units added</dt><dd>{formatCount(data.units)}</dd></div>
        </dl>
      </>}
  </section>;
}
