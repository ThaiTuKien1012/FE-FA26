import type { F03ExactSnapshot as F03Snapshot } from '../f03.api';
import { useUtilityProductNames } from '../f03.products';
import { groupSnapshotWarnings, snapshotWarningExplanation, snapshotWarningProductId } from '../f03.snapshot-warnings';

type SnapshotWarningSource = Pick<F03Snapshot, 'warnings' | 'status'>;

/** Full saved warnings belong in Snapshot Details, never in a table popup. */
export function SnapshotWarnings({ snapshot, originals = false, compact = false }: { snapshot: SnapshotWarningSource; originals?: boolean; compact?: boolean }) {
  const warnings = snapshot.warnings ?? [];
  const groups = groupSnapshotWarnings(warnings);
  const ids = groups.map(group => snapshotWarningProductId(group.original)).filter((id): id is number => id !== null);
  const names = useUtilityProductNames(ids);
  if (!warnings.length) return <p className="text-sm text-[#6d7974]">No warnings were recorded for this snapshot.</p>;
  return <div>
    {!compact && <p className="text-sm text-[#6d7974]">{warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}. Identical messages are grouped with their original counts. Saved status: {snapshot.status}.</p>}
    <ol className={compact ? 'space-y-2' : 'mt-4 space-y-3'}>{groups.map(group => <li key={group.original} className={'rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-900 ' + (compact ? 'p-3' : 'p-4')}><p className="whitespace-pre-wrap break-words leading-relaxed">{snapshotWarningExplanation(group.original, names)}</p>{group.count > 1 && <p className="mt-2 text-xs font-semibold">Repeated {group.count} times</p>}{originals && <details className="mt-3 text-xs"><summary className="cursor-pointer font-medium">Original warning</summary><pre className="mt-2 whitespace-pre-wrap break-all font-mono">{group.original}</pre></details>}</li>)}</ol>
    {!compact && <p className="mt-4 text-xs leading-relaxed text-[#6d7974]">Warnings do not mean the snapshot failed. Saved values remain unchanged.</p>}
    {originals && <details className="mt-4 text-xs text-[#6d7974]"><summary className="cursor-pointer font-medium">Original warnings (saved)</summary><pre className="mt-2 whitespace-pre-wrap break-all">{JSON.stringify(warnings, null, 2)}</pre></details>}
  </div>;
}

export function CompactSnapshotWarnings({ snapshot }: { snapshot: SnapshotWarningSource }) {
  const count = snapshot.warnings?.length ?? 0;
  if (!count) return null;
  return <details data-snapshot-warnings className="rounded-xl border border-amber-200 bg-amber-50/50 text-sm">
    <summary className="cursor-pointer rounded-xl px-4 py-3 font-semibold text-amber-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356b54]">Snapshot Warnings <span className="ml-2 font-normal">{count} {count === 1 ? 'warning' : 'warnings'}</span></summary>
    <div className="px-3 pb-3"><SnapshotWarnings snapshot={snapshot} compact /></div>
  </details>;
}
