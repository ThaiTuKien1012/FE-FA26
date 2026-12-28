import { NoTransactionDataOr } from '../../guidance/NoTransactionDataPanel';
import { useEffect, useState } from 'react';
import { STOCK_VERSION, isFrozenV2, type F03MatrixItem, type F03MatrixPage } from '../f03.api';
import { completeMatrix, matrixRowWarnings, sortMatrix, utilityNumber, type MatrixSort, type MatrixSortKey } from '../f03.presentation';
import { useUtilityProductNames } from '../f03.products';
import { field, Metrics, Pager, readable, Technical, warningText, Warnings } from './F03Shared';

function RowIssues({ issues }: { issues: string[] }) {
  return issues.length ? <details className="text-xs text-amber-900"><summary className="cursor-pointer leading-5"><span className="block font-semibold">Needs Attention</span><span className="underline underline-offset-2">View Issue</span></summary><ul className="mt-2 space-y-2">{issues.map((issue, index) => <li key={index}>{warningText(issue)}</li>)}</ul><p className="mt-2">This warning concerns the product or its saved evidence. It does not remove this historical transaction.</p></details> : <span className="text-xs text-[#6d7974]">—</span>;
}
export function UtilityMatrixTable({ result, loadPage, busy, names: supplied = {}, technical = true, embedded = false, summaryWarnings, showDatasetWarnings = true }: { result: F03MatrixPage; loadPage: (page: number) => void; busy: boolean; names?: Record<number, string>; technical?: boolean; embedded?: boolean; summaryWarnings?: string[]; showDatasetWarnings?: boolean }) {
  const names = useUtilityProductNames(result.items.map(row => row.productId), supplied);
  const [sort, setSort] = useState<MatrixSort | null>(null);
  useEffect(() => setSort(null), [result.matrixHash, result.sourceHash]);
  const full = completeMatrix(result), w2 = result.configuration ? isFrozenV2(result.configuration) : false;
  const priority = result.configuration?.config.scoringVersion === STOCK_VERSION;
  const items = sortMatrix(result, sort, names);
  const warnings = summaryWarnings ?? result.warnings;
  const columns: [string, MatrixSortKey | null][] = [['Transaction', 'transactionId'], ['Product', 'productId'], ['Quantity', 'quantity'], ...(w2 ? [priority ? ['Priority (U)', 'priorityValue'] : ['Expiry Risk', 'expiryRisk'], ['Seasonal Priority', 'seasonWeight']] as [string, MatrixSortKey][] : []), ['Priority Multiplier', 'weightValue'], ['Weighted Utility', 'weightedUtility'], ['Attention', null]];
  const product = (row: F03MatrixItem) => <><span className="line-clamp-2 min-h-10 font-semibold" title={names[row.productId] ?? `Product #${row.productId}`}>{names[row.productId] ?? `Product #${row.productId}`}</span><small className="mt-1 block font-normal text-[#6d7974]">Product #{row.productId}</small></>;
  return <div aria-busy={busy} className={busy ? 'opacity-60' : ''}>
    {!embedded && <p className="mb-3 text-xs leading-relaxed text-[#6d7974]">Weighted Utility is the saved priority-adjusted utility used for mining, not revenue or profit. Saved values remain unchanged.</p>}
    {showDatasetWarnings && warnings.length > 0 && <div data-matrix-warning-summary><Warnings compact warnings={warnings} /></div>}
    {items.length ? <>
      {full && <label className="mb-3 block max-w-sm text-xs font-medium xl:hidden">Sort all rows<select aria-label="Sort all matrix rows" disabled={busy} className={field} value={sort ? `${sort.key}:${sort.direction}` : ''} onChange={event => { const [key, direction] = event.target.value.split(':'); setSort(key ? { key: key as MatrixSortKey, direction: direction as 'asc' | 'desc' } : null); }}><option value="">Saved order</option>{columns.flatMap(([label, key]) => key ? [<option key={`${key}:asc`} value={`${key}:asc`}>{label} · Ascending</option>, <option key={`${key}:desc`} value={`${key}:desc`}>{label} · Descending</option>] : [])}</select></label>}
      {(!embedded || sort && full) && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6d7974]">{!embedded && <p>{full ? 'Column sorting applies to all rows in this dataset.' : 'Rows follow saved transaction order. Sorting is available when all rows fit on one page.'}</p>}{sort && full && <button type="button" disabled={busy} className="font-semibold text-[#356b54] underline" onClick={() => setSort(null)}>Reset Order</button>}</div>}
      <div className="hidden rounded-xl border border-[#e7e2d8] xl:block"><table className="f03-table f03-data-table"><caption className="sr-only">Utility matrix</caption><colgroup>{(w2 ? [10, 22, 8, 11, 11, 13, 14, 11] : [13, 29, 10, 17, 19, 12]).map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup><thead><tr>{columns.map(([label, key]) => <th key={label} scope="col" aria-sort={key && full && sort?.key === key ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}>{key ? <button type="button" className="text-left disabled:cursor-default" disabled={!full || busy} title={full ? `Sort all rows by ${label}` : 'This dataset spans multiple pages; its saved order is preserved.'} onClick={() => setSort({ key, direction: sort?.key === key && sort.direction === 'asc' ? 'desc' : 'asc' })}>{label}{sort?.key === key && full && (sort.direction === 'asc' ? ' ↑' : ' ↓')}</button> : label}</th>)}</tr></thead><tbody>{items.map(row => <tr key={`${row.transactionId}:${row.productId}`}>
        <td>#{row.transactionId}</td><th scope="row">{product(row)}</th><td>{utilityNumber(row.quantity)}</td>{w2 && <><td>{priority ? row.prioritySource + ' ' + utilityNumber(row.priorityValue ?? null) : utilityNumber(row.expiryRisk)}</td><td>{utilityNumber(row.seasonWeight)}</td></>}<td>{utilityNumber(row.weightValue)}</td><td>{utilityNumber(row.weightedUtility)}</td><td><RowIssues issues={matrixRowWarnings(row, result.warnings)} /></td>
      </tr>)}</tbody></table></div>
      <ul aria-label="Utility matrix rows" className="grid gap-3 xl:hidden">{items.map(row => <li key={`${row.transactionId}:${row.productId}`} className="min-w-0 rounded-xl border border-[#e7e2d8] p-4 text-sm"><p className="break-words">{product(row)}</p><p className="mt-2 text-xs text-[#6d7974]">Transaction #{row.transactionId}</p><div className="mt-3"><Metrics values={[
        ['Quantity', utilityNumber(row.quantity)], ...(w2 ? [priority ? [row.prioritySource ?? 'Priority', utilityNumber(row.priorityValue ?? null)] : ['Expiry Risk', utilityNumber(row.expiryRisk)], ['Seasonal Priority', utilityNumber(row.seasonWeight)]] as [string, string][] : []), ['Priority Multiplier', utilityNumber(row.weightValue)], ['Weighted Utility', utilityNumber(row.weightedUtility)]
      ]} /></div><div className="mt-3"><RowIssues issues={matrixRowWarnings(row, result.warnings)} /></div></li>)}</ul>
    </> : <NoTransactionDataOr><p className="py-4 text-sm text-[#6d7974]">No utility rows were returned for this page. Review the saved sales period, or ask a Store Admin to check transaction imports before preparing new data.</p></NoTransactionDataOr>}
    <Pager hideSingle page={result} onChange={loadPage} label="matrix rows" busy={busy} />

  </div>;
}
