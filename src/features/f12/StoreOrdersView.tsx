import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { Check, Clock, RefreshCw } from 'lucide-react';
import { MANUAL_REFUND_ENABLED } from '../../config/features';
import { formatDateTime } from '../../utils/dateTime';
import { amountsWithDiscount, formatWholeVnd } from '../../utils/money';
import type { SystemRole } from '../../types/users';
import type { OrderDetail, OrderSummary } from '../customer/customer.types';
import { isStoreOrderConflict, isStoreOrderForbidden, storeOrderError, storeOrdersApi } from './storeOrders.api';
import { canCancelOrder, nextOrderStatus, statusUpdate, storeOrderPageSize, storeOrderStatuses, storeOrdersLocation, storeOrdersPath, type NextStatus, type StatusUpdate, type StoreOrderStatus } from './storeOrders.model';
import { PaymentOperationError, paymentOperationMessage, paymentOperationsApi } from './paymentOperations.api';

const panel = 'rounded-xl border border-[var(--hupm-border,#e7e2d8)] bg-white p-4 sm:p-6';
const action = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e7e2d8] bg-white px-4 text-sm font-medium text-[#1e3a2f] hover:bg-[#f3f7f4] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const primary = 'min-h-11 rounded-lg bg-[#356b54] px-4 text-sm font-semibold text-white hover:bg-[#2d604a] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const actionLabels = { PREPARING: 'Start preparing', READY: 'Mark ready', COMPLETED: 'Complete order', CANCELLED: 'Cancel order' };
const danger = 'min-h-11 rounded-lg border border-[#e3b6b0] bg-white px-4 text-sm font-semibold text-[#9b211a] hover:bg-[#fbf1ef] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const storeTimeZone = 'Asia/Ho_Chi_Minh';
const localDateTime = (value: string) => formatDateTime(value, storeTimeZone);
const localTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: storeTimeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function useOrderResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; data?: T; error?: unknown }>();
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ attempt, data });
    }, error => {
      if (!controller.signal.aborted) setResult({ attempt, error });
    });
    return () => controller.abort();
  }, [attempt, load]);
  const current = result?.attempt === attempt ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: !current,
    reload: () => setAttempt(value => value + 1),
    update: (data: T) => setResult({ attempt, data }),
  };
}

const fulfillment: Record<StoreOrderStatus, { label: string; tone: string }> = {
  PENDING_PAYMENT: { label: 'New order', tone: 'bg-orange-100 text-orange-800' },
  CONFIRMED: { label: 'Confirmed', tone: 'bg-teal-100 text-teal-800' },
  PREPARING: { label: 'Preparing', tone: 'bg-blue-100 text-blue-800' },
  READY: { label: 'Ready', tone: 'bg-violet-100 text-violet-800' },
  COMPLETED: { label: 'Completed', tone: 'bg-green-100 text-green-800' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-red-100 text-red-800' },
  EXPIRED: { label: 'Expired', tone: 'bg-gray-100 text-gray-700' },
};
const payment: Record<string, { label: string; tone: string }> = {
  UNPAID: { label: 'Unpaid', tone: 'bg-amber-600' },
  PAID: { label: 'Paid', tone: 'bg-green-700' },
  REVIEW_REQUIRED: { label: 'Review required', tone: 'bg-orange-600' },
  PARTIALLY_REFUNDED: { label: 'Partially refunded', tone: 'bg-blue-600' },
  REFUNDED: { label: 'Refunded', tone: 'bg-gray-500' },
};

function FulfillmentBadge({ status }: { status: string }) {
  const item = fulfillment[status as StoreOrderStatus];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${item?.tone ?? 'bg-gray-100 text-gray-700'}`}>{item?.label ?? status.replaceAll('_', ' ')}</span>;
}

function PaymentStatus({ order }: { order: OrderSummary }) {
  const item = payment[order.paymentStatus];
  const pickup = order.paymentStatus === 'UNPAID' && ['PENDING_PAYMENT', 'PREPARING', 'READY'].includes(order.fulfillmentStatus);
  return <span className="inline-flex items-center gap-2 text-sm"><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${item?.tone ?? 'bg-gray-500'}`}/>{pickup ? 'Pay at pickup' : item?.label ?? order.paymentStatus.replaceAll('_', ' ')}</span>;
}

function OrderProgress({ status }: { status: string }) {
  const first = status === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING_PAYMENT';
  const terminal = status === 'CANCELLED' || status === 'EXPIRED';
  const steps: StoreOrderStatus[] = terminal ? [first, status] : [first, 'PREPARING', 'READY', 'COMPLETED'] as const;
  const active = steps.findIndex(step => step === status);
  if (active < 0) return null;
  return <ol aria-label="Order progress" className="flex">
    {steps.map((step, index) => {
      const completed = index < active;
      const current = index === active;
      const marker = current
        ? terminal ? 'border-[#9b211a] bg-[#9b211a] text-white ring-red-100' : 'border-[#1e3a2f] bg-[#1e3a2f] text-white ring-[#edf5f0]'
        : completed ? 'border-[#356b54] bg-[#356b54] text-white' : 'border-[#e7e2d8] bg-white text-[#57534e]';
      return <li key={step} aria-current={current ? 'step' : undefined}
        className={`relative flex min-w-0 flex-1 flex-col items-center gap-2 px-0.5 text-center text-xs sm:px-1 ${index <= active ? 'font-semibold text-[#1e3a2f]' : 'text-[#57534e]'}`}>
        {index > 0 && <span aria-hidden="true" className={`absolute -left-1/2 top-4 h-0.5 w-full -translate-y-1/2 ${index <= active ? 'bg-[#356b54]' : 'bg-[#e7e2d8]'}`}/>}
        <span aria-hidden="true" className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full border ${marker} ${current ? 'ring-4' : ''}`}>
          {completed || (step === 'COMPLETED' && current) ? <Check className="size-4"/> : index + 1}
        </span>
        <span className="max-w-full wrap-break-word">{step === 'PENDING_PAYMENT' && status !== step ? 'Order placed' : fulfillment[step].label}
          {completed && <span className="sr-only"> (completed)</span>}
        </span>
      </li>;
    })}
  </ol>;
}

function LoadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="space-y-3">
    <p role="alert" className="text-red-800">{storeOrderError(error)}</p>
    <button type="button" onClick={retry} className={action}>Retry loading</button>
  </div>;
}

type Follow = (event: MouseEvent<HTMLAnchorElement>) => void;

function StoreOrderList({ page, status, follow }: { page: number; status?: StoreOrderStatus; follow: Follow }) {
  const resource = useOrderResource(useCallback(async (signal: AbortSignal) => {
    const rows = await storeOrdersApi.list(page, storeOrderPageSize, signal, status);
    const hasNext = rows.length === storeOrderPageSize
      && page < Math.floor(2_147_483_647 / storeOrderPageSize)
      && (await storeOrdersApi.list(page + 1, storeOrderPageSize, signal, status)).length > 0;
    return { rows, hasNext };
  }, [page, status]));
  return <>
    <header className="flex items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold text-[#191c1b] sm:text-3xl">Store Orders</h1>
      <button type="button" aria-label="Refresh orders" title="Refresh orders" className={action.replace('px-4', 'w-11')}
        disabled={resource.loading} onClick={resource.reload}><RefreshCw aria-hidden="true" className="size-4"/></button>
    </header>
    <nav aria-label="Filter orders by status" className="grid auto-rows-fr grid-cols-2 gap-1 rounded-xl border border-[#e7e2d8] bg-[#F4F7F4] p-1.5 sm:grid-cols-4 lg:grid-cols-8">
      {[undefined, ...storeOrderStatuses].map(option => <a key={option ?? 'all'} href={storeOrdersPath(0, null, option)}
        onClick={follow} aria-current={status === option ? 'page' : undefined}
        className="flex min-h-11 min-w-0 items-center justify-center rounded-lg px-1 py-2 text-center text-sm font-medium text-[#243B30] hover:bg-white focus-visible:outline-2 aria-[current=page]:bg-[#1E3A2F] aria-[current=page]:text-white">
        {option ? fulfillment[option].label : 'All orders'}
      </a>)}
    </nav>
    <section className={panel} aria-label="Store order list" aria-busy={resource.loading}>
      {resource.loading && <p role="status">Loading Store orders...</p>}
      {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
      {resource.data && (resource.data.rows.length > 0
        ? <div className="overflow-x-auto"><table role="table" className="block w-full text-left text-sm lg:table lg:min-w-[680px]">
          <thead className="sr-only lg:not-sr-only lg:table-header-group bg-[#F4F7F4] text-xs font-semibold text-[#42534A]"><tr>
            {['Order', 'Date placed', 'Order status', 'Payment', 'Total', 'Action'].map(label => <th scope="col" key={label}
              className={`px-3 py-3 ${label === 'Action' || label === 'Total' ? 'text-right' : ''}`}>{label}</th>)}
          </tr></thead>
          <tbody role="rowgroup" className="block divide-y divide-[#e7e2d8] lg:table-row-group">{resource.data.rows.map(order => <tr role="row" key={order.orderId} className="grid grid-cols-2 items-center gap-x-2 py-2 hover:bg-[#F5F9F4] lg:table-row">
            <th scope="row" role="rowheader" className="col-span-2 break-all px-2 py-2 font-semibold text-[#263C2E] lg:whitespace-nowrap lg:px-3 lg:py-3">Order #{order.orderId}</th>
            <td role="cell" className="col-span-2 px-2 py-2 text-[#57534e] tabular-nums lg:whitespace-nowrap lg:px-3 lg:py-3"><time dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time></td>
            <td role="cell" className="px-2 py-2 lg:px-3 lg:py-3"><FulfillmentBadge status={order.fulfillmentStatus}/></td>
            <td role="cell" className="px-2 py-2 lg:px-3 lg:py-3"><PaymentStatus order={order}/></td>
            <td role="cell" className="break-words px-2 py-2 font-semibold tabular-nums lg:whitespace-nowrap lg:px-3 lg:py-3 lg:text-right">{formatWholeVnd(order.totalAmount)}</td>
            <td role="cell" className="px-2 py-2 text-right lg:px-3 lg:py-3"><a href={storeOrdersPath(page, order.orderId, status)}
              className={action+' whitespace-nowrap'} onClick={follow} aria-label={`View Details for order #${order.orderId}`}>View Details</a></td>
          </tr>)}</tbody>
        </table></div>
        : <p role="status">{page > 0 ? 'No orders on this page.' : status ? 'No orders match this status.' : 'This Store has no orders yet.'}</p>)}
      <nav aria-label="Store orders pages" className="mt-5 flex flex-wrap items-center gap-3">
        {page > 0 && <a className={action} href={storeOrdersPath(page - 1, null, status)} onClick={follow}>Previous page</a>}
        <span className="text-sm">Page {page + 1}</span>
        {resource.data?.hasNext && <a className={action} href={storeOrdersPath(page + 1, null, status)} onClick={follow}>Next page</a>}
      </nav>
    </section>
  </>;
}

function OrderAmounts({ order }: { order: OrderDetail }) {
  const amounts = amountsWithDiscount(order.totalAmount, order.savings)!;
  const totals = [
    ['Before discount', amounts.before],
    ['Discount', amounts.discount],
    ['Order total', amounts.toPay],
    ['Paid', order.paidAmount],
  ] as const;
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)]">
    <section className={panel}><h3 className="mb-3 text-lg font-semibold">Order Items</h3>
    <ul aria-label="Recorded order items" className="divide-y divide-[#e7e2d8] border-y border-[#e7e2d8]">
      {order.items.map(item => <li key={item.productId} className="grid gap-3 py-4 xl:grid-cols-[minmax(8rem,1fr)_2fr] xl:items-center">
        <p className="break-words font-semibold">{item.name}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-[#57534e]">Quantity</dt><dd className="font-semibold">{item.quantity}</dd></div>
          <div><dt className="text-[#57534e]">Unit price</dt><dd className="font-semibold">{formatWholeVnd(item.unitPrice)}</dd></div>
          <div><dt className="text-[#57534e]">Discount</dt><dd className="font-semibold">{formatWholeVnd(item.discountAmount)}</dd></div>
          <div><dt className="text-[#57534e]">Line total</dt><dd className="font-semibold">{formatWholeVnd(item.lineTotal)}</dd></div>
        </dl>
      </li>)}
    </ul>
    </section>
    <section className={panel}><h3 className="mb-3 text-lg font-semibold">Payment Summary</h3>
      <PaymentStatus order={order}/>
      <dl className="mt-4 space-y-3 text-sm">
        {totals.map(([label, value]) => <div key={label} className={`flex flex-wrap justify-between gap-x-3 ${label === 'Order total' ? 'border-t border-[#e7e2d8] pt-3 text-base' : ''}`}>
          <dt className="text-[#57534e]">{label}</dt><dd className="font-semibold tabular-nums">{formatWholeVnd(value)}</dd>
        </div>)}
      </dl>
    </section>
  </div>;
}

function RefundForm({ order, reload, onRecorded }: { order: OrderDetail; reload: () => void; onRecorded: () => void }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const lastWrite = useRef<{ body: string; key: string } | null>(null);
  async function record() {
    const value = Number(amount);
    if (busy || !Number.isFinite(value) || value < 0.01 || !reason.trim() || !reference.trim()) return;
    const body = { amount: value, reason: reason.trim(), reference: reference.trim() };
    const serialized = JSON.stringify(body);
    const key = lastWrite.current?.body === serialized ? lastWrite.current.key : crypto.randomUUID();
    lastWrite.current = { body: serialized, key };
    setBusy(true); setNotice('');
    try {
      await paymentOperationsApi.refund(order.orderId, body, key);
      lastWrite.current = null;
      setAmount(''); setReason(''); setReference('');
      onRecorded();
      reload();
    } catch (error) {
      const uncertain = !(error instanceof PaymentOperationError) || error.status === null || error.status >= 500;
      setNotice(uncertain ? 'The refund result is unknown. Retry with the same values; this page will reuse the request key.' : paymentOperationMessage(error));
      if (!uncertain) reload();
    }
    finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-xl border border-[#e7e2d8] p-4" aria-label="Manual refund">
    <h3 className="font-semibold">Record a manual refund</h3>
    <p className="text-sm text-[#57534e]">This creates an audit record only. Confirm the external refund separately. Paid amount: {formatWholeVnd(order.paidAmount)}.</p>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <form className="grid gap-3 sm:grid-cols-3" onSubmit={event => { event.preventDefault(); void record(); }}>
      <label className="text-sm">Amount (VND)<input type="number" min="0.01" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border px-3" /></label>
      <label className="text-sm">Reason<input required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border px-3" /></label>
      <label className="text-sm">External reference<input required maxLength={128} value={reference} onChange={event => setReference(event.target.value)} className="mt-1 block min-h-11 w-full rounded-lg border px-3" /></label>
      <button type="submit" className={primary} disabled={busy || !amount || !reason.trim() || !reference.trim()}>{busy ? 'Recording…' : 'Record refund'}</button>
    </form>
  </section>;
}

function OrderConfirmation({ order, cancelOrder, pending, error, onClose, onConfirm }: {
  order: OrderDetail; cancelOrder: boolean; pending: boolean; error?: string; onClose: () => void; onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();
  useEffect(() => {
    const node = dialog.current;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    node?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      node?.close();
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={dialog} aria-labelledby={title} aria-describedby={description} aria-busy={pending}
    onCancel={event => { event.preventDefault(); if (!pending) onClose(); }}
    className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-[#e7e2d8] bg-white p-0 text-[#191c1b] shadow-xl backdrop:bg-[#14251B]/40 backdrop:backdrop-blur-sm">
    <div className="space-y-3 p-5 sm:p-6">
      <h2 id={title} className="text-xl font-semibold">{cancelOrder ? `Cancel order #${order.orderId}?` : 'Confirm payment at pickup'}</h2>
      {!cancelOrder && <div className="rounded-xl bg-[#EDF5F0] px-4 py-3 text-[#1E3A2F]"><p className="text-sm">Amount to collect</p><p className="text-2xl font-semibold tabular-nums">{formatWholeVnd(order.totalAmount)}</p></div>}
      <p id={description} className="text-sm text-[#57534e]">{cancelOrder ? 'The reserved items will be released. This cannot be undone.' : 'Confirm you received the payment and handed over the order.'}</p>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
    <footer className="flex flex-wrap justify-end gap-2 border-t border-[#e7e2d8] bg-[#F4F7F4] px-5 py-4 sm:px-6">
      <button type="button" autoFocus disabled={pending} className={action} onClick={onClose}>{cancelOrder ? 'Keep order' : 'Not yet'}</button>
      <button type="button" disabled={pending} className={cancelOrder ? danger.replace('bg-white', 'bg-red-700').replace('text-[#9b211a]', 'text-white').replace('hover:bg-[#fbf1ef]', 'hover:bg-red-800') : primary}
        onClick={onConfirm}>{pending ? (cancelOrder ? 'Cancelling...' : 'Confirming...') : (cancelOrder ? 'Cancel order' : 'Confirm payment and complete')}</button>
    </footer>
  </dialog>;
}

function StoreOrderDetail({ orderId, role }: { orderId: string; role: SystemRole }) {
  const resource = useOrderResource(useCallback((signal: AbortSignal) => storeOrdersApi.detail(orderId, signal), [orderId]));
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState<NextStatus | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});
  const inFlight = useRef(false);
  const lastUpdate = useRef<StatusUpdate | null>(null);
  const order = resource.data;
  const readOnly = role !== 'Store Admin' || forbidden;
  const next = order && !readOnly ? nextOrderStatus(role, order.fulfillmentStatus, order.paymentStatus) : null;
  const cancellable = !!order && !readOnly && canCancelOrder(role, order.fulfillmentStatus, order.paymentStatus);
  const unpaid = order?.paymentStatus === 'UNPAID';
  const newOrder = order?.fulfillmentStatus === 'PENDING_PAYMENT' && unpaid;
  const holdExpired = newOrder && !(Date.parse(order.expiresAt) > Date.now());
  const collectsPayment = next === 'COMPLETED' && unpaid;

  const confirmation = confirming === 'COMPLETED' && collectsPayment || confirming === 'CANCELLED' && cancellable ? confirming : null;

  async function apply(status: NextStatus) {
    if (!order || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFeedback({});
    try {
      const update = statusUpdate(lastUpdate.current, orderId, order.version, status);
      lastUpdate.current = update;
      const updated = await storeOrdersApi.advance(update);
      lastUpdate.current = null;
      resource.update(updated);
      setConfirming(null);
      setFeedback({ success: status === 'CANCELLED' ? 'Order cancelled. Reserved items were released.'
        : collectsPayment ? 'Payment and pickup confirmed. Stock has been updated.'
        : `Order updated to ${updated.fulfillmentStatus}.` });
    } catch (error) {
      setFeedback({ error: storeOrderError(error) });
      if (isStoreOrderForbidden(error)) {
        setForbidden(true);
        setConfirming(null);
        lastUpdate.current = null;
      } else if (isStoreOrderConflict(error)) {
        setConfirming(null);
        lastUpdate.current = null;
        resource.reload();
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  return <section className="space-y-4" aria-label="Store order detail">
    {feedback.error && !confirmation && <p role="alert" className="text-red-800">{feedback.error}</p>}
    {feedback.success && <p role="status" className="text-[#1e3a2f]">{feedback.success}</p>}
    {resource.loading && <p role="status">Loading order…</p>}
    {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
    {order && <>
      <div className={panel+' space-y-4'}><div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex flex-wrap items-center gap-3"><h1 className="break-all text-2xl font-semibold">Order #{order.orderId}</h1><FulfillmentBadge status={order.fulfillmentStatus}/></div>
          <time className="text-sm text-[#57534e]" dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time>
        </div>
        {!holdExpired && (cancellable || next) && <div className="ml-auto flex flex-wrap justify-end gap-2">
          {cancellable && <button type="button" disabled={pending} className={danger}
            onClick={() => { setFeedback({}); setConfirming('CANCELLED'); }}>Cancel order</button>}
          {next && <button type="button" disabled={pending} className={primary}
            onClick={() => { if (collectsPayment) { setFeedback({}); setConfirming('COMPLETED'); } else void apply(next); }}>
            {pending ? 'Updating order…' : collectsPayment ? 'Collect payment & complete' : actionLabels[next]}
          </button>}
        </div>}
        {readOnly && <p className="text-sm text-[#57534e]">View only. A Store Admin updates the order status.</p>}
      </div>
      <OrderProgress status={order.fulfillmentStatus}/>
      {newOrder && !holdExpired && <p className="flex w-fit items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
        <Clock aria-hidden="true" className="size-4 shrink-0"/>
        <span>Reserved until <time dateTime={order.expiresAt}>{localTime.format(new Date(order.expiresAt))}</time></span>
      </p>}
      {holdExpired && <p role="status" className="text-sm text-[#9b211a]">This order's hold has expired. Refresh the order to check its status.</p>}
      {holdExpired && <button type="button" className={action} onClick={resource.reload}>Refresh order</button>}
      </div>
      {confirmation && <OrderConfirmation order={order} cancelOrder={confirmation === 'CANCELLED'} pending={pending}
        error={feedback.error} onClose={() => { setConfirming(null); setFeedback({}); }} onConfirm={() => void apply(confirmation)}/>}
      <OrderAmounts order={order} />
      {MANUAL_REFUND_ENABLED && !readOnly && ['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
        && <RefundForm order={order} reload={resource.reload} onRecorded={() => setFeedback({ success: 'Manual refund recorded. No provider refund was sent.' })} />}
    </>}
  </section>;
}

export function StoreOrdersView({ role }: { role: SystemRole }) {
  const [{ page, orderId, status }, setLocation] = useState(() => storeOrdersLocation(window.location.search));
  useEffect(() => {
    const onPopState = () => setLocation(storeOrdersLocation(window.location.search));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const follow: Follow = event => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const { pathname, search } = new URL(event.currentTarget.href);
    window.history.pushState({ screen: 'store-orders' }, '', pathname + search);
    setLocation(storeOrdersLocation(search));
    window.scrollTo(0, 0);
  };
  return <div className="mx-auto w-full min-w-0 max-w-6xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
    {orderId
      ? <><nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-sm">
          <a href={storeOrdersPath(page, null, status)} onClick={follow} className="font-medium text-[#356B54] hover:underline">Store Orders</a>
          <span aria-hidden="true">/</span><span aria-current="page" className="break-all text-[#57534e]">Order #{orderId}</span>
        </nav>
        <StoreOrderDetail key={orderId} orderId={orderId} role={role} /></>
      : <StoreOrderList key={`${status ?? 'all'}:${page}`} page={page} status={status} follow={follow} />}
  </div>;
}
