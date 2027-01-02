import { kilometres } from '../customer/delivery';
import { PickupDetails } from '../customer/components/PickupContactFields';
import { StoreImage } from '../customer/components/CustomerMedia';
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { ArrowLeft, Check, Clock, ClockAlert, Package, RefreshCw } from 'lucide-react';
import { formatDateTime } from '../../utils/dateTime';
import { amountsWithDiscount, formatWholeVnd } from '../../utils/money';
import type { SystemRole } from '../../types/users';
import type { OrderDetail, OrderSummary } from '../customer/customer.types';
import { F02TableEmpty } from '../store/components/F02Table';
import { returnToListIfMissing } from '../notifications/notificationNavigation';
import { isStoreOrderConflict, isStoreOrderForbidden, storeOrderError, storeOrdersApi } from './storeOrders.api';
import { canCancelOrder, cancellationReasons, historyText, nextOrderStatus, statusUpdate, storeOrderLabels, storeOrderPageSize, storeOrderStatuses, storeOrdersLocation, storeOrdersPath, type NextStatus, type StatusUpdate, type StoreOrderStatus } from './storeOrders.model';
import '../store/components/F02Table.css';
import './StoreOrdersView.css';

const panel = 'min-w-0 rounded-xl border border-[#e7e2d8] bg-white p-4 shadow-sm sm:p-5';
const pageTitle = 'text-3xl font-semibold tracking-tight text-[#191c1b]';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356b54]';
const action = `inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e7e2d8] bg-white px-4 text-sm font-semibold text-[#1e3a2f] hover:bg-[#f0f6f1] disabled:opacity-40 ${focus}`;
const primary = `min-h-11 rounded-lg bg-[#1e3a2f] px-4 text-sm font-semibold text-white hover:bg-[#356b54] disabled:opacity-40 ${focus}`;
const actionLabels = { PREPARING: 'Start preparing', READY: 'Mark ready', COMPLETED: 'Complete order', CANCELLED: 'Cancel order' };
const danger = 'min-h-11 rounded-lg border border-[#e3b6b0] bg-white px-4 text-sm font-semibold text-[#9b211a] hover:bg-[#fbf1ef] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const badge = 'inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-xs font-semibold leading-4';
const neutralBadge = 'bg-[#f1f2ef] text-[#575f58]';
const storeTimeZone = 'Asia/Ho_Chi_Minh';
const localDateTime = (value: string) => formatDateTime(value, storeTimeZone);
const localTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: storeTimeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function useOrderResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [{ attempt, keepData }, setRequest] = useState({ attempt: 0, keepData: false });
  const [result, setResult] = useState<{ attempt: number; data?: T; error?: unknown }>();
  const refresh = useCallback(() => {
    setRequest(previous => ({ attempt: previous.attempt + 1, keepData: true }));
  }, []);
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
    data: !current && keepData ? result?.data : current?.data,
    error: current?.error,
    loading: !current,
    reload: () => setRequest(previous => ({ attempt: previous.attempt + 1, keepData: false })),
    refresh,
    update: (data: T) => setResult({ attempt, data }),
  };
}

const fulfillment: Record<StoreOrderStatus, { label: string; tone: string }> = {
  PENDING_PAYMENT: { label: storeOrderLabels.PENDING_PAYMENT, tone: 'bg-orange-100 text-orange-800' },
  CONFIRMED: { label: storeOrderLabels.CONFIRMED, tone: 'bg-[#edf5f0] text-[#356b54]' },
  PREPARING: { label: storeOrderLabels.PREPARING, tone: 'bg-blue-100 text-blue-800' },
  READY: { label: storeOrderLabels.READY, tone: 'bg-violet-100 text-violet-800' },
  COMPLETED: { label: storeOrderLabels.COMPLETED, tone: 'bg-emerald-100 text-emerald-700' },
  CANCELLED: { label: storeOrderLabels.CANCELLED, tone: 'bg-red-100 text-red-700' },
  EXPIRED: { label: storeOrderLabels.EXPIRED, tone: neutralBadge },
};
const payment: Record<string, { label: string; tone: string }> = {
  UNPAID: { label: 'Unpaid', tone: 'bg-amber-100 text-amber-800' },
  PAID: { label: 'Paid', tone: 'bg-emerald-100 text-emerald-700' },
  REVIEW_REQUIRED: { label: 'Review required', tone: 'bg-orange-100 text-orange-800' },
  PARTIALLY_REFUNDED: { label: 'Partially refunded', tone: 'bg-blue-100 text-blue-800' },
  REFUNDED: { label: 'Refunded', tone: neutralBadge },
};

function deliveryLabel(status:string, delivery:boolean, original:string) {
  if (!delivery) return original;
  return status === 'READY' ? 'Out for delivery' : status === 'COMPLETED' ? 'Delivered' : original;
}

function FulfillmentBadge({ status, delivery }: { status: string; delivery:boolean }) {
  const item = fulfillment[status as StoreOrderStatus];
  return <span className={`${badge} ${item?.tone ?? neutralBadge}`}>{deliveryLabel(status,delivery,item?.label ?? status.replaceAll('_', ' '))}</span>;
}

function PaymentStatus({ order }: { order: OrderSummary }) {
  const item = payment[order.paymentStatus];
  const transfer = order.paymentMethod === 'SEPAY_TRANSFER';
  const pickup = !transfer && order.paymentStatus === 'UNPAID' && ['PENDING_PAYMENT', 'PREPARING', 'READY'].includes(order.fulfillmentStatus);
  const status = item?.label ?? order.paymentStatus.replaceAll('_', ' ');
  return <span className={`${badge} ${item?.tone ?? neutralBadge}`}>{transfer ? `SePay · ${status}` : pickup ? order.method==='DELIVERY' ? 'Pay on delivery' : 'Pay at pickup' : status}</span>;
}

function OrderProgress({ status, delivery }: { status: string; delivery:boolean }) {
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
        <span className="max-w-full wrap-break-word">{step === 'PENDING_PAYMENT' && status !== step ? 'Order placed' : deliveryLabel(step,delivery,fulfillment[step].label)}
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

function StoreOrderList({ page, status, follow, admin }: { admin: boolean; page: number; status?: StoreOrderStatus; follow: Follow }) {
  const resource = useOrderResource(useCallback(async (signal: AbortSignal) => {
    const rows = await storeOrdersApi.list(page, storeOrderPageSize, signal, status);
    const hasNext = rows.length === storeOrderPageSize
      && page < Math.floor(2_147_483_647 / storeOrderPageSize)
      && (await storeOrdersApi.list(page + 1, storeOrderPageSize, signal, status)).length > 0;
    return { rows, hasNext };
  }, [page, status]));
  const rows = resource.data?.rows ?? [];
  const emptyMessage = !resource.data || rows.length ? undefined
    : page > 0 ? 'No orders on this page.' : status ? 'No orders match this status.' : 'This Store has no orders yet.';
  return <>
    <header className="flex items-center justify-between gap-3">
      <div>
        <h1 className={pageTitle}>Store Orders</h1>
        <p className="mt-1 text-[#6d7974]">Manage and track orders for your store.</p>
      </div>
      <button type="button" aria-label="Refresh orders" title="Refresh orders"
        className={`shrink-0 rounded-lg border border-[#e7e2d8] bg-white p-3 text-[#1e3a2f] shadow-sm hover:bg-[#f0f6f1] disabled:opacity-40 ${focus}`}
        disabled={resource.loading} onClick={resource.reload}><RefreshCw aria-hidden="true" className="size-4"/></button>
    </header>
    <nav aria-label="Filter orders by status" className="grid auto-rows-fr grid-cols-2 gap-1 rounded-xl border border-[#e7e2d8] bg-white p-1.5 shadow-sm sm:grid-cols-4 lg:grid-cols-8">
      {[undefined, ...storeOrderStatuses].map(option => <a key={option ?? 'all'} href={storeOrdersPath(0, null, option)}
        onClick={follow} aria-current={status === option ? 'page' : undefined}
        className={`flex min-h-11 min-w-0 items-center justify-center rounded-lg px-1 py-2.5 text-center text-sm font-semibold text-[#6d7974] hover:bg-[#faf8f5] aria-[current=page]:bg-[#1e3a2f] aria-[current=page]:text-white ${focus}`}>
        {option ? fulfillment[option].label : 'All orders'}
      </a>)}
    </nav>
    <section className="min-w-0 space-y-3" aria-label="Store order list" aria-busy={resource.loading}>
      {resource.loading && <p className={`${panel} text-sm text-[#6d7974]`} role="status">Loading Store orders...</p>}
      {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
      {resource.data && <>
        <div className="f02-table-scroll" role="region" aria-label="Store orders table" tabIndex={0}>
          <table role="table" aria-label="Store orders" className="f02-data-table f12-orders-table">
            <colgroup><col className="w-[16%]"/><col className="w-[20%]"/><col className="w-[16%]"/><col className="w-[17%]"/><col className="w-[15%]"/><col className="w-[16%]"/></colgroup>
            <thead className="sr-only lg:not-sr-only lg:table-header-group"><tr>
              {['Order', 'Date placed', 'Order status', 'Payment', 'Total', 'Action'].map(label => <th scope="col" key={label}
                className={label === 'Total' ? 'f02-numeric' : label === 'Action' ? 'text-right' : undefined}>{label}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {rows.map(order => <tr role="row" key={order.orderId}>
                <th scope="row" role="rowheader" className="wrap-anywhere font-semibold text-[#1e3a2f]">Order #{order.orderId}</th>
                <td role="cell" data-label="Date placed" className="text-[#6d7974] tabular-nums"><time dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time></td>
                <td role="cell" data-label="Order status"><FulfillmentBadge status={order.fulfillmentStatus} delivery={order.method==='DELIVERY'}/>
                  {admin && order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentMethod !== 'SEPAY_TRANSFER' &&
                    <p className="text-sm">Accept before <time dateTime={order.expiresAt}>{localDateTime(order.expiresAt)}</time></p>}</td>
                <td role="cell" data-label="Payment"><PaymentStatus order={order}/></td>
                <td role="cell" data-label="Total" className="f02-numeric wrap-anywhere font-semibold">{formatWholeVnd(order.totalAmount)}</td>
                <td role="cell" className="text-right"><a href={storeOrdersPath(page, order.orderId, status)}
                  className="f02-product-manage" onClick={follow} aria-label={`View Details for order #${order.orderId}`}>View Details</a></td>
              </tr>)}
              <F02TableEmpty columns={6} message={emptyMessage} />
            </tbody>
          </table>
        </div>
        <div className="f02-pagination f12-orders-pagination">
          {rows.length > 0 && <span className="f02-page-range">Showing {page * storeOrderPageSize + 1}–{page * storeOrderPageSize + rows.length} orders</span>}
          <nav aria-label="Store orders pages">
            {page > 0 ? <a className="f02-page-step" href={storeOrdersPath(page - 1, null, status)} onClick={follow}>Previous page</a>
              : <button type="button" className="f02-page-step" disabled>Previous page</button>}
            <span className="text-center tabular-nums">Page {page + 1}</span>
            {resource.data.hasNext ? <a className="f02-page-step" href={storeOrdersPath(page + 1, null, status)} onClick={follow}>Next page</a>
              : <button type="button" className="f02-page-step" disabled>Next page</button>}
          </nav>
        </div>
      </>}
    </section>
  </>;
}

function OrderAmounts({ order }: { order: OrderDetail }) {
  const amounts = amountsWithDiscount(order.subtotal ?? order.totalAmount, order.savings)!;
  const method = order.paymentMethod === 'PAY_AT_PICKUP' ? order.method==='DELIVERY' ? 'Pay on delivery' : 'Pay at pickup'
    : order.paymentMethod === 'SEPAY_TRANSFER' ? 'SePay transfer' : '—';
  const totals = [
    ['Before discount', amounts.before],
    ['Discount', amounts.discount],
    ...(order.method==='DELIVERY' ? [['Shipping fee',order.shippingFee ?? 0] as const] : []),
    ['Order total', order.totalAmount],
    ['Paid', order.paidAmount],
  ] as const;
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)]">
    <section className={panel}><h3 className="mb-2.5 text-lg font-semibold tracking-tight">Order Items</h3>
    <ul aria-label="Recorded order items" className="divide-y divide-[#e7e2d8] border-t border-[#e7e2d8]">
      {order.items.map(item => <li key={item.productId} className="grid gap-2 py-3 last:pb-0 xl:grid-cols-[minmax(8rem,1fr)_2fr] xl:items-center xl:gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <StoreImage src={item.imageUrl ?? null} alt="" className="size-12 shrink-0 object-contain"
            fallback={<span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-lg bg-[#F8F7F4] text-[#89988E]"><Package className="size-6"/></span>} />
          <p className="min-w-0 wrap-anywhere font-semibold">{item.name}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm tabular-nums sm:grid-cols-4">
          <div><dt className="text-[#6d7974]">Quantity</dt><dd className="font-semibold">{item.quantity}</dd></div>
          <div><dt className="text-[#6d7974]">Unit price</dt><dd className="wrap-anywhere font-semibold">{formatWholeVnd(item.unitPrice)}</dd></div>
          <div><dt className="text-[#6d7974]">Discount</dt><dd className="wrap-anywhere font-semibold">{formatWholeVnd(item.discountAmount)}</dd></div>
          <div><dt className="text-[#6d7974]">Line total</dt><dd className="wrap-anywhere font-semibold">{formatWholeVnd(item.lineTotal)}</dd></div>
        </dl>
      </li>)}
    </ul>
    </section>
    <section className={panel}>
      <h3 className="text-lg font-semibold tracking-tight">Payment Summary</h3>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex items-baseline justify-between gap-x-3 px-3 py-1">
          <dt className="text-[#6d7974]">Payment method</dt>
          <dd className="min-w-0 wrap-anywhere text-right font-semibold">{method}</dd>
        </div>
        {totals.map(([label, value]) => <div key={label} className={`flex items-baseline justify-between gap-x-3 px-3 ${label === 'Order total' ? 'rounded-lg bg-[#edf5f0] py-2 text-base font-semibold text-[#1e3a2f]' : 'py-1'}`}>
          <dt className={label === 'Order total' ? undefined : 'text-[#6d7974]'}>{label}</dt>
          <dd className="min-w-0 wrap-anywhere text-right font-semibold tabular-nums">{formatWholeVnd(value)}</dd>
        </div>)}
      </dl>
    </section>
  </div>;
}

function OrderConfirmation({ order, cancelOrder, pending, error, onClose, onConfirm }: {
  order: OrderDetail; cancelOrder: boolean; pending: boolean; error?: string; onClose: () => void; onConfirm: (reason?: string, note?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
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
      <h2 id={title} className="text-xl font-semibold">{cancelOrder ? `Cancel order #${order.orderId}?` : order.method==='DELIVERY' ? 'Confirm payment on delivery' : 'Confirm payment at pickup'}</h2>
      {!cancelOrder && <div className="rounded-xl bg-[#EDF5F0] px-4 py-3 text-[#1E3A2F]"><p className="text-sm">Amount to collect</p><p className="text-2xl font-semibold tabular-nums">{formatWholeVnd(order.totalAmount)}</p></div>}
      {cancelOrder && <fieldset disabled={pending} className="grid gap-3">
        <label>Reason for cancellation
          <select className="block w-full rounded-lg border p-3" required value={reason} onChange={event => setReason(event.target.value)}>
            <option value="">Choose a reason</option>
            {Object.entries(cancellationReasons).map(([code, label]) => <option key={code} value={code}>{code==='NOT_COLLECTED' && order.method==='DELIVERY'?'Could not deliver':label}</option>)}
          </select>
        </label>
        <label>Note for the customer {reason === 'OTHER' ? '(required)' : '(optional)'}
          <textarea className="block w-full rounded-lg border p-2" maxLength={200} required={reason === 'OTHER'}
            value={note} onChange={event => setNote(event.target.value)} />
        </label>
      </fieldset>}
      <p id={description} className="text-sm text-[#57534e]">{cancelOrder && order.paymentStatus==='PAID'
        ? `The customer already paid ${formatWholeVnd(order.paidAmount)}. The system does not return the money. Contact the customer.`
        : cancelOrder ? 'The reserved items will be released. This cannot be undone.' : 'Confirm you received the payment and handed over the order.'}</p>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
    <footer className="flex flex-wrap justify-end gap-2 border-t border-[#e7e2d8] bg-[#F4F7F4] px-5 py-4 sm:px-6">
      <button type="button" autoFocus disabled={pending} className={action} onClick={onClose}>{cancelOrder ? 'Keep order' : 'Not yet'}</button>
      <button type="button" disabled={pending || (cancelOrder && (!reason || (reason === 'OTHER' && !note.trim())))} className={cancelOrder ? danger.replace('bg-white', 'bg-red-700').replace('text-[#9b211a]', 'text-white').replace('hover:bg-[#fbf1ef]', 'hover:bg-red-800') : primary}
        onClick={() => onConfirm(reason || undefined, note || undefined)}>{pending ? (cancelOrder ? 'Cancelling...' : 'Confirming...') : (cancelOrder ? 'Cancel order' : 'Confirm payment and complete')}</button>
    </footer>
  </dialog>;
}

function StoreOrderDetail({ orderId, role }: { orderId: string; role: SystemRole }) {
  const resource = useOrderResource(useCallback((signal: AbortSignal) => storeOrdersApi.detail(orderId, signal), [orderId]));
  useEffect(() => {
    if (resource.error) returnToListIfMissing(resource.error, storeOrdersPath(0));
  }, [resource.error]);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState<NextStatus | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});
  const [elapsedDeadline, setElapsedDeadline] = useState<number>();
  const inFlight = useRef(false);
  const lastUpdate = useRef<StatusUpdate | null>(null);
  const checkedDeadlines = useRef(new Set<number>());
  const { loading, refresh } = resource;
  const order = resource.data;
  const readOnly = role !== 'Store Admin' || forbidden;
  const next = order && !readOnly ? nextOrderStatus(role, order.fulfillmentStatus, order.paymentStatus, order.paymentMethod) : null;
  const cancellable = !!order && !readOnly && canCancelOrder(role, order.fulfillmentStatus, order.paymentStatus, order.paymentMethod);
  const transfer = order?.paymentMethod === 'SEPAY_TRANSFER';
  const unpaid = order?.paymentStatus === 'UNPAID';
  const newOrder = order?.fulfillmentStatus === 'PENDING_PAYMENT' && unpaid;
  const deadline = newOrder ? Date.parse(order.expiresAt) : NaN;
  const holdExpired = newOrder && (elapsedDeadline === deadline || !(deadline > Date.now()));
  const reservationExpired = holdExpired || order?.fulfillmentStatus === 'EXPIRED';
  const collectsPayment = next === 'COMPLETED' && unpaid && !transfer;

  useEffect(() => {
    if (!Number.isFinite(deadline)) return;
    let timer: number;
    const checkDeadline = () => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) setElapsedDeadline(deadline);
      else timer = window.setTimeout(checkDeadline, Math.min(remaining, 2_147_483_647));
    };
    checkDeadline();
    return () => window.clearTimeout(timer);
  }, [deadline]);

  useEffect(() => {
    if (!holdExpired || loading || pending || !Number.isFinite(deadline) || checkedDeadlines.current.has(deadline)) return;
    checkedDeadlines.current.add(deadline);
    setConfirming(null);
    refresh();
  }, [deadline, holdExpired, loading, pending, refresh]);

  const canConfirm = confirming === 'COMPLETED' && collectsPayment || confirming === 'CANCELLED' && cancellable;
  const confirmation = canConfirm && (!holdExpired || pending) ? confirming : null;

  async function apply(status: NextStatus, reason?: string, note?: string) {
    if (!order || inFlight.current || loading || (newOrder && !(deadline > Date.now()))) return;
    inFlight.current = true;
    setPending(true);
    setFeedback({});
    try {
      const update = statusUpdate(lastUpdate.current, orderId, order.version, status, undefined, { reason, note });
      lastUpdate.current = update;
      const updated = await storeOrdersApi.advance(update);
      lastUpdate.current = null;
      resource.update({ ...order, ...updated, contact: order.contact });
      if (order.history) resource.reload();
      setConfirming(null);
      setFeedback({ success: status === 'CANCELLED' && order.paymentStatus==='PAID' ? 'Order cancelled. Contact the customer about their payment.'
        : status === 'CANCELLED' ? 'Order cancelled. Reserved items were released.'
        : collectsPayment && order.method==='DELIVERY' ? 'Payment and delivery confirmed.'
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
    {loading && !order && <p role="status">Loading order…</p>}
    {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
    {order && <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className={`${pageTitle} wrap-anywhere`}>Order #{order.orderId}</h1><FulfillmentBadge status={order.fulfillmentStatus} delivery={order.method==='DELIVERY'}/></div>
          <div className="mt-1 flex items-start gap-x-2 text-sm tabular-nums sm:gap-x-3">
            <time className="text-[#6d7974]" dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time>
            {(newOrder || reservationExpired) && <p role="status" className={`flex items-start gap-1.5 font-medium [&>svg]:mt-0.5 ${reservationExpired ? 'text-red-700' : 'text-orange-800'}`}>
              {reservationExpired ? <><ClockAlert aria-hidden="true" className="size-4 shrink-0"/>Reservation expired</>
                : <><Clock aria-hidden="true" className="size-4 shrink-0"/><span>{!transfer && !readOnly ? 'Accept before' : 'Reserved until'} <time dateTime={order.expiresAt}>{localTime.format(new Date(order.expiresAt))}</time></span></>}
            </p>}
          </div>
          {transfer && newOrder && !holdExpired && <p className="mt-1 text-sm text-[#6d7974]">Awaiting bank transfer. Preparation starts after payment is confirmed.</p>}
          {readOnly && <p className="mt-1 text-sm text-[#6d7974]">View only. A Store Admin updates the order status.</p>}
        </div>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {!holdExpired && cancellable && <button type="button" disabled={pending || loading} className={danger}
            onClick={() => { setFeedback({}); setConfirming('CANCELLED'); }}>Cancel order</button>}
          {!holdExpired && next && <button type="button" disabled={pending || loading} className={primary}
            onClick={() => { if (collectsPayment) { setFeedback({}); setConfirming('COMPLETED'); } else void apply(next); }}>
            {pending ? 'Updating order…' : collectsPayment ? 'Collect payment & complete' : next==='READY' && order.method==='DELIVERY' ? 'Start delivery' : actionLabels[next]}
          </button>}
          <button type="button" aria-label="Refresh order" title={loading ? 'Refreshing order' : 'Refresh order'}
            aria-busy={loading} disabled={pending || loading} onClick={refresh}
            className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-[#e7e2d8] bg-white text-[#1e3a2f] shadow-sm hover:bg-[#f0f6f1] disabled:opacity-40 ${focus}`}>
            <RefreshCw aria-hidden="true" className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`}/>
          </button>
        </div>
      </header>
      <div className="space-y-3 rounded-xl border border-[#e7e2d8] bg-white px-3 py-2.5 shadow-sm sm:px-5 sm:py-3">
        <OrderProgress status={order.fulfillmentStatus} delivery={order.method==='DELIVERY'}/>
      </div>
      {confirmation && <OrderConfirmation order={order} cancelOrder={confirmation === 'CANCELLED'} pending={pending}
        error={feedback.error} onClose={() => { setConfirming(null); setFeedback({}); }} onConfirm={(reason, note) => void apply(confirmation, reason, note)}/>}
      <section className={panel} aria-label="Customer Information">
        <h3 className="mb-2.5 text-lg font-semibold tracking-tight">Customer Information</h3>
        {/* DEC-20261230-02: "—" means an old order without contact, so a role without access gets its own line. */}
        {readOnly ? <p className="text-sm text-[#6d7974]">Contact details are visible to the Store Admin only.</p>
          : <><PickupDetails delivery={order.method==='DELIVERY'} contact={order.contact} />
            {order.deliveryAddress && <div className="mt-3 wrap-anywhere">
              <h4 className="font-semibold">Delivery address</h4>
              <p>{order.deliveryAddress} · {kilometres(order.distanceKm,'en')}</p>
              <a className="underline" target="_blank" rel="noreferrer"
                href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(order.deliveryAddress)}>Open in Google Maps</a>
            </div>}</>}
      </section>
      {order.history && <section className={panel}><h3 className="font-semibold">Order history</h3>
        <ol>{order.history.map((event, i) => {
          const line = historyText(event);
          return <li className="wrap-anywhere py-1" key={i}>
            <time dateTime={event.time}>{localDateTime(event.time)}</time> · <strong>{deliveryLabel(event.status,order.method==='DELIVERY',line.status)}</strong> · {line.actor}
            {line.reason && <p>Reason: {order.method==='DELIVERY' && event.reason==='NOT_COLLECTED'?'Could not deliver':line.reason}</p>}
            {line.note && <p>Note: {line.note}</p>}
          </li>;
        })}</ol>
      </section>}
      <OrderAmounts order={order} />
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
  return <div className="f02-wide-table-view min-w-0 space-y-4 text-[#191c1b]">
    {orderId
      ? <><a href={storeOrdersPath(page, null, status)} onClick={follow} aria-label="Back to Store Orders"
          className={`flex w-fit items-center gap-2 rounded text-sm font-medium text-[#356b54] hover:underline ${focus}`}>
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0"/>Store Orders
        </a>
        <StoreOrderDetail key={`${role}:${orderId}`} orderId={orderId} role={role} /></>
      : <StoreOrderList admin={role === 'Store Admin'} key={`${status ?? 'all'}:${page}`} page={page} status={status} follow={follow} />}
  </div>;
}
