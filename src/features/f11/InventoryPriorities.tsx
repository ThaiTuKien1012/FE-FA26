import { useCallback, useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { authService } from '../../services/authService';
import { formatDate } from '../../utils/dateTime';
import { getPathForScreen } from '../../utils/navigationRouter';
import type { F03PushPage } from '../f03/f03.api';
import { Failure, useResource, type Resource } from './dashboardResources';
import { f11Api } from './f11.api';
import { formatCount } from './f11.model';

export function priorityBatchCount(shown: number, total: number) {
  if (!Number.isSafeInteger(total) || total < shown || total < 0) return 'Priority batch count unavailable';
  const count = shown < total ? formatCount(shown) + ' of ' + formatCount(total) : formatCount(total);
  return count + (total === 1 ? ' priority batch' : ' priority batches');
}

const batchDate = (value: string | null) => formatDate(value).replaceAll('/', '-');
const columns = ['Product', 'Push day', 'Expiry date', 'Remaining'];

export function InventoryPriorities({ push }: { push: Resource<F03PushPage> }) {
  const items = push.settled ? push.data?.items : undefined;
  const rows = useMemo(() => items?.slice(0, 5) ?? [], [items]);
  const names = useResource(useCallback((signal: AbortSignal) =>
    f11Api.productNames(rows.map(row => row.productId), signal), [rows]), rows.length > 0, false);
  const allowed = authService.isScreenAllowed(authService.getCurrentUser(), 'store-batches');
  return <section className="f11-inventory f11-panel" aria-label="Inventory Priorities">
    <header><h2>Inventory Priorities</h2>
      {allowed && <a href={getPathForScreen('store-batches')}>View batches <ArrowUpRight size={15} aria-hidden="true" /></a>}
    </header>
    {push.error ? <Failure error={push.error} retry={push.retry} />
      : !push.settled ? <div className="f11-inventory-loading" role="status"><span className="sr-only">Loading batches to prioritize…</span></div>
      : push.data && <>
        {push.data.totalElements === 0 && !rows.length ? <p>No batches to prioritize.</p>
          : <p>{priorityBatchCount(rows.length, push.data.totalElements)}</p>}
        {!!names.error && <Failure error={names.error} retry={names.retry} />}
        {rows.length > 0 && <table role="table" aria-label="Priority batches">
          <thead role="rowgroup"><tr role="row">{columns.map(label => <th role="columnheader" scope="col" key={label}>{label}</th>)}</tr></thead>
          <tbody role="rowgroup">{rows.map(row => <tr role="row" key={row.batchId}>
            <th role="rowheader" scope="row">{names.data?.get(row.productId) ?? (names.loading ? 'Loading name…' : 'Product name unavailable')}</th>
            {[batchDate(row.pushDay), batchDate(row.expiryDate), Number.isSafeInteger(row.remainingQuantity) && row.remainingQuantity >= 0 ? formatCount(row.remainingQuantity) : '—'].map((value, i) =>
              <td role="cell" key={columns[i+1]}><span aria-hidden="true">{columns[i+1]}</span>{value}</td>)}
          </tr>)}</tbody>
        </table>}
      </>}
  </section>;
}
