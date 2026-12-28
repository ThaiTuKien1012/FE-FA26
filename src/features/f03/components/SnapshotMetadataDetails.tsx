import { STOCK_VERSION } from '../f03.api';
import type { F03ExactSnapshot as F03Snapshot } from '../f03.api';
import { importancePercent, utilityNumber } from '../f03.presentation';
import { X } from 'lucide-react';
import { formatDate, formatDateRange, formatDateTime } from '../../../utils/dateTime';
import { Button, readable, secondary } from './F03Shared';
import { SeasonDialog } from './SeasonDialog';
import { CompactSnapshotWarnings } from './SnapshotWarnings';

export function SnapshotDetailsHeader({ snapshot, id = snapshot?.snapshotId, onClose }: { snapshot?: F03Snapshot | null; id?: number; onClose?: () => void }) {
  return <div className="flex items-center justify-between gap-3">
    <div className="flex min-w-0 flex-wrap items-center gap-3"><h2 className="text-xl font-semibold">Snapshot #{id}</h2>
      {snapshot && <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + (snapshot.status === 'READY' ? 'bg-[#e5f1e8] text-[#254f3a]' : 'bg-white/15 text-white')}>{snapshot.status === 'READY' ? 'READY' : readable(snapshot.status)}</span>}
    </div>
    {onClose && <button type="button" aria-label="Close dialog" onClick={onClose} className="shrink-0 rounded-lg p-2 text-white/85 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"><X size={20} aria-hidden="true" /></button>}
  </div>;
}

/** Uses the exact list response only. No snapshot-detail or matrix request. */
export function SnapshotMetadataDetails({ snapshot, opener, onClose }: { snapshot: F03Snapshot; opener: HTMLElement; onClose: () => void }) {
  return <SeasonDialog title={`Snapshot #${snapshot.snapshotId} Details`} headerContent={<SnapshotDetailsHeader snapshot={snapshot} onClose={onClose} />} wide busy={false} returnFocus={opener} onClose={onClose} footer={<Button className={secondary} onClick={onClose}>Close</Button>}>
    <SnapshotMetadataContent snapshot={snapshot} showHeader={false} />
  </SeasonDialog>;
}

export function SnapshotMetadataContent({ snapshot, showHeader = true }: { snapshot: F03Snapshot; showHeader?: boolean }) {
  const configuration = snapshot.configuration;
  return <div data-snapshot-details className="space-y-5">
    {showHeader && <header className="rounded-xl bg-[#1e3a2f] px-4 py-4 text-white"><SnapshotDetailsHeader snapshot={snapshot} /></header>}
    <section aria-label="Snapshot summary" className="space-y-4">
      <dl className="rounded-xl border border-[#d8e5dc] bg-[#eef5f0] px-4 py-4"><dt className="text-xs font-medium text-[#52685a]">Total Weighted Utility</dt><dd className="mt-1 break-words text-2xl font-semibold tabular-nums text-[#254f3a] sm:text-3xl">{utilityNumber(snapshot.totalWeightedUtility)}</dd></dl>
      <dl className="grid gap-4 text-sm sm:grid-cols-3">{[
        ['Sales Period', formatDateRange(snapshot.rangeStart, snapshot.rangeEnd)], ['Analysis Date', formatDate(snapshot.asOfDate)], ['Created At', formatDateTime(snapshot.createdAt, 'Asia/Ho_Chi_Minh')]
      ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-[#6d7974]">{label}</dt><dd className="mt-1 break-words font-medium tabular-nums">{value}</dd></div>)}</dl>
    </section>
    <section className="border-t border-[#e7e2d8] pt-4"><h3 className="mb-3 text-sm font-semibold text-[#254f3a]">Saved Weight Settings</h3>
      {configuration ? <>
        <dl data-saved-weight-settings className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{('salesWindowDays' in configuration.config ? [
          [configuration.config.scoringVersion === STOCK_VERSION ? 'Expiry or Stock Importance' : 'Expiry Importance', importancePercent(configuration.config.alpha)], ['Season Importance', importancePercent(configuration.config.beta)],
          ['Priority Strength', utilityNumber(configuration.config.lambda)], ['Sales Window (days)', configuration.config.salesWindowDays]
        ] : [
          ['Stock Importance', importancePercent(configuration.config.alpha)], ['Expiry Importance', importancePercent(configuration.config.beta)], ['Season Importance', importancePercent(configuration.config.gamma)],
          ['Priority Strength', utilityNumber(configuration.config.lambda)], ['Expiry Window (days)', configuration.config.expiryWindowDays],
          ['Stock Priority Enabled', configuration.config.enableStock ? 'Yes' : 'No'], ['Expiry Priority Enabled', configuration.config.enableExpiry ? 'Yes' : 'No'], ['Season Priority Enabled', configuration.config.enableSeason ? 'Yes' : 'No']
        ]).map(([label, value]) => <div key={String(label)} className="min-w-0"><dt className="text-xs font-medium text-[#6d7974]">{label}</dt><dd className="mt-1 break-words font-semibold tabular-nums">{value ?? 'Unavailable'}</dd></div>)}</dl>
        {'seasons' in configuration && configuration.seasons.length > 0 && <div className="mt-4 text-sm"><h3 className="font-semibold">Saved Seasons</h3><ul className="mt-3 space-y-2">{configuration.seasons.map(season => <li key={season.seasonId}>{season.name} &middot; {formatDateRange(season.startDate, season.endDate)} &middot; Priority {utilityNumber(season.weight)}</li>)}</ul></div>}
      </> : <p className="text-sm text-[#6d7974]">Saved settings are not available for this snapshot.</p>}
    </section>
    <CompactSnapshotWarnings snapshot={snapshot} />
  </div>;
}
