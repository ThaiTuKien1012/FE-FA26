import { miningButton, miningDate } from '../f05.display';
import type { RequestView } from '../f05.types';
import { MiningStatusBadge } from './MiningStatusBadge';

/** System monitoring only. Request IDs identify analyses; execution Run IDs
 * remain separate in details. Preserve the order returned by the backend. */
export function SystemAnalysisList({ items, onSelect, selectedId = null, recent = false }: {
  items: RequestView[]; onSelect: (id: number) => void; selectedId?: number | null; recent?: boolean;
}) {
  const recentButton = 'inline-flex h-9 items-center rounded-lg border border-[#D5E0D3] bg-white px-3 text-sm font-semibold text-[#356B54] hover:bg-[#EDF5F0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54]';
  const cell = recent ? 'px-3 py-2.5 align-middle first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5' : 'px-3 py-4';
  const action = (item: RequestView) => <button type="button" className={(recent ? recentButton : miningButton) + ' whitespace-nowrap'} aria-label={`View details for analysis #${item.requestId}`} aria-pressed={selectedId === item.requestId} onClick={() => onSelect(item.requestId)}>View Details</button>;
  return <>
    <table className={'hidden w-full text-left text-sm xl:table ' + (recent ? 'bg-white' : 'table-fixed')}><caption className="sr-only">{recent ? 'Recent analyses' : 'Analyses for the selected store, newest first'}</caption>
      <colgroup>{(recent ? [16, 15, 22, 46, 1] : [12, 12, 18, 15, 25, 18]).map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup>
      <thead className={'border-y border-[#E7E2D8] text-[#6D7974] '+(recent?'bg-[#F5F7F2] text-xs text-[#64745F]':'bg-[#FAF8F5] text-xs')}><tr>{['Analysis ID', 'Snapshot', 'Status', ...(!recent ? ['Submitted By'] : []), 'Submitted At', recent ? 'Actions' : 'Action'].map(label => <th scope="col" className={'px-3 py-3 ' + (recent ? 'font-semibold first:pl-4 last:pr-4 last:text-right sm:first:pl-5 sm:last:pr-5' : 'font-medium')} key={label}>{label}</th>)}</tr></thead>
      <tbody className={'divide-y ' + (recent ? 'divide-[#EBEEE7]' : 'divide-[#E7E2D8]')}>{items.map(item => <tr key={item.requestId} className={(recent ? 'h-16 hover:bg-[#F5F9F4] ' : '') + (selectedId === item.requestId ? 'bg-[#F3F8F4]' : '')}>
        <th scope="row" className={cell + ' break-words font-semibold' + (recent ? ' text-[#263C2E]' : '')}>#{item.requestId}</th><td className={cell + ' break-words'}>#{item.snapshotId}</td>
        <td className={cell}><MiningStatusBadge friendly kind="request" status={item.status} /></td>
        {!recent && <td className="break-words px-3 py-4">User #{item.requestedBy}</td>}
        <td className={cell + ' text-[#6D7974]' + (recent ? ' whitespace-nowrap tabular-nums' : '')}><time dateTime={item.createdAt}>{miningDate(item.createdAt, false)}</time></td><td className={cell + (recent ? ' text-right' : '')}>{action(item)}</td>
      </tr>)}</tbody>
    </table>
    <ul aria-label={recent ? 'Recent analysis cards' : 'Analysis history cards'} className="divide-y divide-[#E7E2D8] xl:hidden">{items.map(item => <li key={item.requestId} className={'p-4 ' + (selectedId === item.requestId ? 'bg-[#F3F8F4]' : '')}>
      <div className="flex flex-wrap items-start justify-between gap-3"><p className="font-semibold">Analysis #{item.requestId}</p><MiningStatusBadge friendly kind="request" status={item.status} /></div>
      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-[#6D7974]">Snapshot</dt><dd>#{item.snapshotId}</dd></div>{!recent && <div><dt className="text-xs text-[#6D7974]">Submitted By</dt><dd>User #{item.requestedBy}</dd></div>}<div><dt className="text-xs text-[#6D7974]">Submitted At</dt><dd><time dateTime={item.createdAt}>{miningDate(item.createdAt, false)}</time></dd></div></dl>
      <div className={'mt-4' + (recent ? ' text-right' : '')}>{action(item)}</div>
    </li>)}</ul>
  </>;
}
