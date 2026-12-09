import { formatDate, formatDateRange } from '../../../utils/dateTime';
import type { F03ExactSnapshot as F03Snapshot } from '../f03.api';
import { utilityNumber } from '../f03.presentation';
import { Button, navigate, readable, secondary } from './F03Shared';

function SnapshotStatus({ snapshot }: { snapshot: F03Snapshot }) {
  return <span className={'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ' + (snapshot.status === 'READY' ? 'bg-[#eef5f0] text-[#356b54]' : 'bg-[#f4f1ec] text-[#6d7974]')}>{snapshot.status === 'READY' ? 'READY' : readable(snapshot.status)}</span>;
}
function WarningCount({ snapshot }: { snapshot: F03Snapshot }) {
  return Boolean(snapshot.warnings?.length) && <p className="f03-snapshot-warning rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">{snapshot.warnings.length} {snapshot.warnings.length === 1 ? 'warning' : 'warnings'}</p>;
}

export function MerchantSnapshotList({ items, busy, readOnly = false, onView }: { items: F03Snapshot[]; busy: boolean; readOnly?: boolean; onView?: (snapshot: F03Snapshot, opener: HTMLElement) => void }) {
  if (!items.length) return <div className="rounded-xl border border-dashed border-[#e7e2d8] px-4 py-6 text-sm">
    <p className="font-medium">No saved snapshots yet</p>
    <p className="mt-1 text-[#6d7974]">{readOnly ? 'READY snapshots from your store will appear here.' : 'Choose a sales period and create a snapshot to save it here.'}</p>
  </div>;
  const action = (snapshot: F03Snapshot) => <Button disabled={busy} className={secondary + ' f03-snapshot-view whitespace-nowrap'} aria-label={'View Details for Snapshot #' + snapshot.snapshotId} onClick={event => onView ? onView(snapshot, event.currentTarget) : navigate('f03-snapshot-detail', snapshot.snapshotId)}>View Details</Button>;
  return <>
    <div className="f03-snapshot-desktop -mx-4 sm:-mx-6">
      <table aria-label="Saved snapshots" className="f03-table f03-snapshot-table">
        <colgroup>{[14, 23, 16, 21, 13, 13].map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr>{['Snapshot', 'Sales Period', 'Analysis Date', 'Total Weighted Utility', 'Status', 'Actions'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{items.map(snapshot => <tr key={snapshot.snapshotId}>
          <th scope="row" className="font-semibold text-[#1e3a2f]">Snapshot #{snapshot.snapshotId}</th>
          <td>{formatDateRange(snapshot.rangeStart, snapshot.rangeEnd)}</td>
          <td>{formatDate(snapshot.asOfDate)}</td>
          <td className="font-medium">{utilityNumber(snapshot.totalWeightedUtility)}</td>
          <td><div className="flex flex-col items-start gap-1.5"><SnapshotStatus snapshot={snapshot} /><WarningCount snapshot={snapshot} /></div></td>
          <td>{action(snapshot)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <ul aria-label="Saved snapshots" className="f03-snapshot-list">{items.map(snapshot => <li key={snapshot.snapshotId} className="f03-snapshot-row">
    <div className="f03-snapshot-identity">
      <h3 className="text-base font-semibold text-[#1e3a2f]">Snapshot #{snapshot.snapshotId}</h3>
      <p className="mt-0.5 text-xs leading-5 text-[#6d7974]"><span className="sr-only">Sales period: </span>{formatDateRange(snapshot.rangeStart, snapshot.rangeEnd)}</p>
    </div>
    <dl className="f03-snapshot-metrics">
      <div><dt>Analysis date</dt><dd>{formatDate(snapshot.asOfDate)}</dd></div>
      <div><dt>Total weighted utility</dt><dd>{utilityNumber(snapshot.totalWeightedUtility)}</dd></div>
    </dl>
    <div className="f03-snapshot-controls">
      <div className="f03-snapshot-status">
        <span className="sr-only">Status: </span>
        <SnapshotStatus snapshot={snapshot} />
      </div>
      <WarningCount snapshot={snapshot} />
      {action(snapshot)}
    </div>
  </li>)}</ul></>;
}
