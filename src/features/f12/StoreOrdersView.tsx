import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { ArrowLeft, Check, ChevronRight, Clock, ClockAlert, RefreshCw, Search } from 'lucide-react';
import { formatDateTime } from '../../utils/dateTime';
import { amountsWithDiscount, formatWholeVnd } from '../../utils/money';
import type { SystemRole } from '../../types/users';
import type { OrderDetail, OrderSummary } from '../customer/customer.types';
import { customerOrderId } from '../customer/customerRoutes';
import { F02TableEmpty } from '../store/components/F02Table';
import { returnToListIfMissing } from '../notifications/notificationNavigation';
import { isStoreOrderConflict, isStoreOrderForbidden, storeOrderError, storeOrdersApi } from './storeOrders.api';
import { canCancelOrder, nextOrderStatus, statusUpdate, storeOrderPageSize, storeOrderStatuses, storeOrdersLocation, storeOrdersPath, type NextStatus, type StatusUpdate, type StoreOrderStatus } from './storeOrders.model';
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
  PENDING_PAYMENT: { label: 'New order', tone: 'bg-orange-100 text-orange-800' },
  CONFIRMED: { label: 'Confirmed', tone: 'bg-[#edf5f0] text-[#356b54]' },
  PREPARING: { label: 'Preparing', tone: 'bg-blue-100 text-blue-800' },
  READY: { label: 'Ready', tone: 'bg-violet-100 text-violet-800' },
  COMPLETED: { label: 'Completed', tone: 'bg-emerald-100 text-emerald-700' },
  CANCELLED: { label: 'Cancelled', tone: 'bg-red-100 text-red-700' },
  EXPIRED: { label: 'Expired', tone: neutralBadge },
};
const listBadgeTone: Record<StoreOrderStatus, string> = {
  PENDING_PAYMENT: 'bg-amber-100 text-amber-800',
  CONFIRMED: 'bg-blue-100 text-blue-800',
  PREPARING: 'bg-purple-100 text-purple-800',
  READY: 'bg-teal-100 text-teal-800',
  COMPLETED: 'bg-green-100 text-green-800',
  CANCELLED: 'bg-red-100 text-red-800',
  EXPIRED: neutralBadge,
};
const paymentLabels: Record<string, string> = {
  UNPAID: 'Unpaid',
  PAID: 'Paid',
  REVIEW_REQUIRED: 'Review required',
  PARTIALLY_REFUNDED: 'Partially refunded',
  REFUNDED: 'Refunded',
};

function FulfillmentBadge({ status }: { status: string }) {
  const item = fulfillment[status as StoreOrderStatus];
  return <span className={`${badge} ${item?.tone ?? neutralBadge}`}>{item?.label ?? status.replaceAll('_', ' ')}</span>;
}

function ListStatusBadge({ status }: { status: string }) {
  const label = status === 'PENDING_PAYMENT' ? 'Pending payment'
    : fulfillment[status as StoreOrderStatus]?.label ?? status.replaceAll('_', ' ');
  return <span className={`${badge} items-center gap-1.5 ${listBadgeTone[status as StoreOrderStatus] ?? neutralBadge}`}>
    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current"/>
    <span className="min-w-0 wrap-anywhere">{label}</span>
  </span>;
}

function PaymentStatus({ order }: { order: OrderSummary }) {
  const method = order.paymentMethod === 'PAY_AT_PICKUP' ? 'Pay at pickup'
    : order.paymentMethod === 'SEPAY_TRANSFER' ? 'SePay' : '—';
  return <>{method}<span className="f12-cell-secondary">{paymentLabels[order.paymentStatus] ?? order.paymentStatus}</span></>;
}

function DatePlaced({ value }: { value: string }) {
  const [date, time] = localDateTime(value).split(' ');
  return <time dateTime={value}>{date.replaceAll('/', '-')}{time && <span className="f12-cell-secondary">{time}</span>}</time>;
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

const statusFilters = [undefined, ...storeOrderStatuses].map(status => ({
  status,
  path: storeOrdersPath(0, null, status),
  label: status === 'PENDING_PAYMENT' ? 'Pending payment' : status ? fulfillment[status].label : 'All orders',
}));

function StoreOrderList({ page, status, follow, navigate }: {
  page: number; status?: StoreOrderStatus; follow: Follow; navigate: (path: string) => void;
}) {
  const [invalidId, setInvalidId] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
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
  return <div className="f12-order-list mx-auto min-w-0 max-w-7xl space-y-4">
    <header className="flex items-center justify-between gap-3">
      <h1 className="min-w-0 text-2xl font-semibold tracking-tight sm:text-3xl">Store Orders</h1>
      <button type="button" aria-label="Refresh orders" title="Refresh orders"
        className={`inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#e1e2db] bg-white text-[#1e3a2f] hover:bg-[#f2f6f1] disabled:opacity-40 ${focus}`}
        disabled={resource.loading} onClick={resource.reload}><RefreshCw aria-hidden="true" className="size-4"/></button>
    </header>
    <nav aria-label="Filter orders by status" className="f12-status-filters">
      <select aria-label="Order status" value={storeOrdersPath(0, null, status)}
        onChange={event => navigate(event.currentTarget.value)}>
        {statusFilters.map(filter => <option key={filter.path} value={filter.path}>{filter.label}</option>)}
      </select>
      {statusFilters.map(filter => <a key={filter.path} href={filter.path} onClick={follow}
        aria-current={filter.status === status ? 'page' : undefined}>{filter.label}</a>)}
    </nav>
    <section className="min-w-0 space-y-3" aria-label="Store order list" aria-busy={resource.loading}>
      <div className="f12-orders-card">
        <form role="search" aria-label="Find order by ID" className="p-4" onSubmit={event => {
          event.preventDefault();
          const id = customerOrderId(inputRef.current?.value.trim().replace(/^#/, '') ?? null);
          if (id) navigate(storeOrdersPath(page, id, status));
          else {
            setInvalidId(true);
            inputRef.current?.focus();
          }
        }}>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative w-[260px] max-w-full">
              <span className="sr-only">Order ID</span>
              <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-4 text-[#626e68]"/>
              <input ref={inputRef} type="text" placeholder="Enter order ID" aria-invalid={invalidId}
                aria-describedby={invalidId ? errorId : undefined} onChange={() => setInvalidId(false)}
                className={`h-10 w-full rounded-[9px] border border-[#e1e2db] pr-3 pl-9 text-sm aria-invalid:border-red-700 ${focus}`}/>
            </label>
            <button type="submit" className={`h-10 rounded-[9px] bg-[#356b54] px-4 text-sm font-semibold text-white hover:bg-[#28543f] ${focus}`}>Find order</button>
          </div>
          {invalidId && <p id={errorId} role="alert" className="mt-2 text-sm text-red-800">Enter a valid order ID.</p>}
        </form>
        {resource.loading && <p className="p-4 text-sm text-[#6d7974]" role="status">Loading Store orders...</p>}
        {!!resource.error && <div className="p-4"><LoadFailure error={resource.error} retry={resource.reload} /></div>}
        {resource.data && <div className="f02-table-scroll" role="region" aria-label="Store orders table" tabIndex={0}>
          <table role="table" aria-label="Store orders" className="f02-data-table f12-orders-table">
            <colgroup><col className="w-[16%]"/><col className="w-[20%]"/><col className="w-[16%]"/><col className="w-[17%]"/><col className="w-[15%]"/><col className="w-[16%]"/></colgroup>
            <thead className="sr-only lg:not-sr-only lg:table-header-group"><tr>
              {['Order', 'Date placed', 'Order status', 'Payment', 'Total', 'Action'].map(label => <th scope="col" key={label}
                className={label === 'Total' ? 'f02-numeric' : label === 'Action' ? 'text-right' : undefined}>{label}</th>)}
            </tr></thead>
            <tbody role="rowgroup">
              {rows.map(order => <tr role="row" key={order.orderId}>
                <th scope="row" role="rowheader" className="wrap-anywhere font-semibold text-[#1e3a2f]">#{order.orderId}</th>
                <td role="cell" data-label="Date placed" className="tabular-nums"><DatePlaced value={order.createdAt}/></td>
                <td role="cell" data-label="Order status"><ListStatusBadge status={order.fulfillmentStatus}/></td>
                <td role="cell" data-label="Payment"><PaymentStatus order={order}/></td>
                <td role="cell" data-label="Total" className="f02-numeric wrap-anywhere font-semibold">{formatWholeVnd(order.totalAmount).replace('₫', 'VND')}</td>
                <td role="cell" className="text-right"><a href={storeOrdersPath(page, order.orderId, status)}
                  className={`inline-flex min-h-10 items-center justify-end gap-1 rounded text-sm font-semibold text-[#356b54] hover:underline ${focus}`}
                  onClick={follow} aria-label={`View Details for order #${order.orderId}`}>View details<ChevronRight aria-hidden="true" className="size-4 shrink-0"/></a></td>
              </tr>)}
              <F02TableEmpty columns={6} message={emptyMessage} />
            </tbody>
          </table>
        </div>}
      </div>
      {resource.data &&
        <div className="f02-pagination f12-orders-pagination">
          {rows.length > 0 && <span className="f02-page-range">Showing {page * storeOrderPageSize + 1}–{page * storeOrderPageSize + rows.length} orders</span>}
          <nav aria-label="Store orders pages">
            {page > 0 ? <a className="f02-page-step" href={storeOrdersPath(page - 1, null, status)} onClick={follow}>Previous page</a>
              : <button type="button" className="f02-page-step" disabled>Previous page</button>}
            <span className="text-center tabular-nums">Page {page + 1}</span>
            {resource.data.hasNext ? <a className="f02-page-step" href={storeOrdersPath(page + 1, null, status)} onClick={follow}>Next page</a>
              : <button type="button" className="f02-page-step" disabled>Next page</button>}
          </nav>
        </div>}
    </section>
  </div>;
}

function OrderAmounts({ order }: { order: OrderDetail }) {
  const amounts = amountsWithDiscount(order.totalAmount, order.savings)!;
  const method = order.paymentMethod === 'PAY_AT_PICKUP' ? 'Pay at pickup'
    : order.paymentMethod === 'SEPAY_TRANSFER' ? 'SePay transfer' : '—';
  const totals = [
    ['Before discount', amounts.before],
    ['Discount', amounts.discount],
    ['Order total', amounts.toPay],
    ['Paid', order.paidAmount],
  ] as const;
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)]">
    <section className={panel}><h3 className="mb-2.5 text-lg font-semibold tracking-tight">Order Items</h3>
    <ul aria-label="Recorded order items" className="divide-y divide-[#e7e2d8] border-t border-[#e7e2d8]">
      {order.items.map(item => <li key={item.productId} className="grid gap-2 py-3 last:pb-0 xl:grid-cols-[minmax(8rem,1fr)_2fr] xl:items-center xl:gap-4">
        <p className="wrap-anywhere font-semibold">{item.name}</p>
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

  async function apply(status: NextStatus) {
    if (!order || inFlight.current || loading || (newOrder && !(deadline > Date.now()))) return;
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
    {loading && !order && <p role="status">Loading order…</p>}
    {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
    {order && <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h1 className={`${pageTitle} wrap-anywhere`}>Order #{order.orderId}</h1><FulfillmentBadge status={order.fulfillmentStatus}/></div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums">
            <time className="text-[#6d7974]" dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time>
            {(newOrder || reservationExpired) && <p role="status" className={`flex items-center gap-1.5 font-medium ${reservationExpired ? 'text-red-700' : 'text-orange-800'}`}>
              {reservationExpired ? <><ClockAlert aria-hidden="true" className="size-4 shrink-0"/>Reservation expired</>
                : <><Clock aria-hidden="true" className="size-4 shrink-0"/><span>Reserved until <time dateTime={order.expiresAt}>{localTime.format(new Date(order.expiresAt))}</time></span></>}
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
            {pending ? 'Updating order…' : collectsPayment ? 'Collect payment & complete' : actionLabels[next]}
          </button>}
          <button type="button" aria-label="Refresh order" title={loading ? 'Refreshing order' : 'Refresh order'}
            aria-busy={loading} disabled={pending || loading} onClick={refresh}
            className={`inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-[#e7e2d8] bg-white text-[#1e3a2f] shadow-sm hover:bg-[#f0f6f1] disabled:opacity-40 ${focus}`}>
            <RefreshCw aria-hidden="true" className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`}/>
          </button>
        </div>
      </header>
      <div className="space-y-3 rounded-xl border border-[#e7e2d8] bg-white px-3 py-2.5 shadow-sm sm:px-5 sm:py-3">
        <OrderProgress status={order.fulfillmentStatus}/>
      </div>
      {confirmation && <OrderConfirmation order={order} cancelOrder={confirmation === 'CANCELLED'} pending={pending}
        error={feedback.error} onClose={() => { setConfirming(null); setFeedback({}); }} onConfirm={() => void apply(confirmation)}/>}
      <section className={panel} aria-label="Customer Information">
        <h3 className="mb-2.5 text-lg font-semibold tracking-tight">Customer Information</h3>
        <dl className="grid grid-cols-3 gap-x-2 gap-y-3 sm:gap-x-5">
          {/* The staff OrderView response does not yet include these customer fields. */}
          {['Recipient', 'Phone number', 'Email', 'Delivery address'].map(label => <div key={label}
            className="min-w-0 last:col-span-3 last:border-t last:border-[#e7e2d8] last:pt-3">
            <dt className="text-xs font-medium text-[#6d7974]">{label}</dt>
            <dd className="mt-1 text-sm font-semibold">—</dd>
          </div>)}
        </dl>
      </section>
      <OrderAmounts order={order} />
    </>}
  </section>;
}

export function StoreOrdersView({ role }: { role: SystemRole }) {
  const [{ page, orderId, status }, setLocation] = useState(() => storeOrdersLocation(window.location.search));
  const filterFocus = useRef<'select' | 'a[aria-current="page"]' | null>(null);
  useEffect(() => {
    if (filterFocus.current) {
      document.querySelector<HTMLElement>(`.f12-status-filters ${filterFocus.current}`)?.focus({ preventScroll: true });
      filterFocus.current = null;
    }
  }, [page, status]);
  useEffect(() => {
    const onPopState = () => setLocation(storeOrdersLocation(window.location.search));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const navigate = (path: string) => {
    const { pathname, search } = new URL(path, window.location.href);
    // Changing the filter remounts the list to reset its resource state.
    const focused = document.activeElement;
    if (search !== window.location.search && focused?.closest('.f12-status-filters')) {
      filterFocus.current = focused.tagName === 'SELECT' ? 'select' : 'a[aria-current="page"]';
    }
    window.history.pushState({ screen: 'store-orders' }, '', pathname + search);
    setLocation(storeOrdersLocation(search));
    window.scrollTo(0, 0);
  };
  const follow: Follow = event => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    navigate(event.currentTarget.href);
  };
  return <div className="f02-wide-table-view min-w-0 space-y-4 text-[#191c1b]">
    {orderId
      ? <><a href={storeOrdersPath(page, null, status)} onClick={follow} aria-label="Back to Store Orders"
          className={`flex w-fit items-center gap-2 rounded text-sm font-medium text-[#356b54] hover:underline ${focus}`}>
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0"/>Store Orders
        </a>
        <StoreOrderDetail key={orderId} orderId={orderId} role={role} /></>
      : <StoreOrderList key={`${status ?? 'all'}:${page}`} page={page} status={status} follow={follow} navigate={navigate} />}
  </div>;
}
