import { MANUAL_REFUND_ENABLED } from '../../config/features';
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { formatDateTime } from '../../utils/dateTime';
import { amountsWithDiscount, formatWholeVnd } from '../../utils/money';
import type { SystemRole } from '../../types/users';
import type { OrderDetail, OrderSummary } from '../customer/customer.types';
import { isStoreOrderConflict, isStoreOrderForbidden, storeOrderError, storeOrdersApi } from './storeOrders.api';
import { canCancelOrder, nextOrderStatus, statusUpdate, storeOrderPageSize, storeOrdersLocation, storeOrdersPath, type NextStatus, type StatusUpdate } from './storeOrders.model';
import { PaymentOperationError, paymentOperationMessage, paymentOperationsApi } from './paymentOperations.api';

const panel = 'rounded-xl border border-[var(--hupm-border,#e7e2d8)] bg-white p-4 sm:p-6';
const action = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-[#e7e2d8] bg-white px-4 text-sm font-medium text-[#1e3a2f] hover:bg-[#f3f7f4] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const primary = 'min-h-11 rounded-lg bg-[#356b54] px-4 text-sm font-semibold text-white hover:bg-[#2d604a] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const actionLabels = { PREPARING: 'Start preparing', READY: 'Mark ready', COMPLETED: 'Complete order', CANCELLED: 'Cancel order' };
const danger = 'min-h-11 rounded-lg border border-[#e3b6b0] bg-white px-4 text-sm font-semibold text-[#9b211a] hover:bg-[#fbf1ef] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2';
const localDateTime = (value: string) => formatDateTime(value, 'Asia/Ho_Chi_Minh');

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

function OrderStatuses({ order }: { order: OrderSummary }) {
  const unpaid = order.paymentStatus === 'UNPAID';
  const transfer = order.paymentMethod === 'SEPAY_TRANSFER';
  const pending = order.fulfillmentStatus === 'PENDING_PAYMENT' && unpaid && !transfer;
  return <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
    <div><dt className="text-[#57534e]">Order status</dt><dd className="font-semibold">{pending ? 'New order' : order.fulfillmentStatus.replaceAll('_', ' ')}</dd></div>
    <div><dt className="text-[#57534e]">Payment</dt><dd className="font-semibold">{transfer ? `SePay · ${order.paymentStatus.replaceAll('_', ' ')}` : unpaid && ['PENDING_PAYMENT', 'PREPARING', 'READY'].includes(order.fulfillmentStatus) ? 'Pay at pickup' : order.paymentStatus.replaceAll('_', ' ')}</dd></div>
  </dl>;
}

function LoadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="space-y-3">
    <p role="alert" className="text-red-800">{storeOrderError(error)}</p>
    <button type="button" onClick={retry} className={action}>Retry loading</button>
  </div>;
}

type Follow = (event: MouseEvent<HTMLAnchorElement>) => void;

function StoreOrderList({ page, follow }: { page: number; follow: Follow }) {
  const resource = useOrderResource(useCallback(async (signal: AbortSignal) => {
    const rows = await storeOrdersApi.list(page, storeOrderPageSize, signal);
    const hasNext = rows.length === storeOrderPageSize
      && page < Math.floor(2_147_483_647 / storeOrderPageSize)
      && (await storeOrdersApi.list(page + 1, storeOrderPageSize, signal)).length > 0;
    return { rows, hasNext };
  }, [page]));
  return <section className={panel} aria-label="Store order list">
    {resource.loading && <p role="status">Loading Store orders…</p>}
    {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
    {resource.data && (resource.data.rows.length > 0
      ? <ul className="divide-y divide-[#e7e2d8]">{resource.data.rows.map(order => <li key={order.orderId}
          className="grid min-w-0 gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[minmax(8rem,1.2fr)_minmax(10rem,1.4fr)_minmax(5rem,.6fr)_auto] lg:items-center">
        <div>
          <h2 className="break-all font-semibold">Order #{order.orderId}</h2>
          <time className="text-sm text-[#57534e]" dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time>
        </div>
        <OrderStatuses order={order} />
        <p className="font-semibold">{formatWholeVnd(order.totalAmount)}</p>
        <a href={storeOrdersPath(page, order.orderId)} className={action} onClick={follow}
          aria-label={`View order #${order.orderId}`}>View order</a>
      </li>)}</ul>
      : <p role="status">{page === 0 ? 'This Store has no orders yet.' : 'No orders on this page.'}</p>)}
    <nav aria-label="Store orders pages" className="mt-5 flex flex-wrap items-center gap-3">
      {page > 0 && <a className={action} href={storeOrdersPath(page - 1)} onClick={follow}>Previous page</a>}
      <span className="text-sm">Page {page + 1}</span>
      {resource.data?.hasNext && <a className={action} href={storeOrdersPath(page + 1)} onClick={follow}>Next page</a>}
    </nav>
  </section>;
}

function OrderAmounts({ order }: { order: OrderDetail }) {
  const amounts = amountsWithDiscount(order.totalAmount, order.savings)!;
  const totals = [
    ['Before discount', amounts.before],
    ['Discount', amounts.discount],
    ['Order total', amounts.toPay],
    ['Paid', order.paidAmount],
  ] as const;
  return <>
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
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
      {totals.map(([label, value]) => <div key={label}><dt className="text-[#57534e]">{label}</dt><dd className="font-semibold">{formatWholeVnd(value)}</dd></div>)}
    </dl>
  </>;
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
  const next = order && !readOnly ? nextOrderStatus(role, order.fulfillmentStatus, order.paymentStatus, order.paymentMethod) : null;
  const cancellable = !!order && !readOnly && canCancelOrder(role, order.fulfillmentStatus, order.paymentStatus, order.paymentMethod);
  const unpaid = order?.paymentStatus === 'UNPAID';
  const newOrder = order?.fulfillmentStatus === 'PENDING_PAYMENT' && unpaid;
  const holdExpired = newOrder && !(Date.parse(order.expiresAt) > Date.now());
  const collectsPayment = next === 'COMPLETED' && unpaid && order?.paymentMethod !== 'SEPAY_TRANSFER';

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
  return <section className={`${panel} space-y-5`} aria-label="Store order detail">
    {feedback.error && <p role="alert" className="text-red-800">{feedback.error}</p>}
    {feedback.success && <p role="status" className="text-[#1e3a2f]">{feedback.success}</p>}
    {resource.loading && <p role="status">Loading order…</p>}
    {!!resource.error && <LoadFailure error={resource.error} retry={resource.reload} />}
    {order && <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-all text-xl font-semibold">Order #{order.orderId}</h2>
          <time className="text-sm text-[#57534e]" dateTime={order.createdAt}>{localDateTime(order.createdAt)}</time>
        </div>
        {!holdExpired && (next || cancellable) && <div className="flex flex-wrap gap-2">
          {next && <button type="button" disabled={pending} className={primary}
            onClick={() => collectsPayment ? setConfirming('COMPLETED') : void apply(next)}>
            {pending ? 'Updating order…' : collectsPayment ? 'Collect payment & complete' : actionLabels[next]}
          </button>}
          {cancellable && <button type="button" disabled={pending} className={danger}
            onClick={() => setConfirming('CANCELLED')}>{actionLabels.CANCELLED}</button>}
        </div>}
        {readOnly && <p className="text-sm text-[#57534e]">View only. A Store Admin updates the order status.</p>}
      </div>
      <OrderStatuses order={order} />
      {newOrder && !holdExpired && <p className="text-sm text-[#57534e]">
        {order.paymentMethod === 'SEPAY_TRANSFER'
          ? `Awaiting bank transfer until ${localDateTime(order.expiresAt)}. Preparation starts after payment is confirmed.`
          : `Reserved until ${localDateTime(order.expiresAt)} unless preparation starts. Payment is collected at pickup.`}
      </p>}
      {holdExpired && <p role="status" className="text-sm text-[#9b211a]">This order's hold has expired. Refresh the order to check its status.</p>}
      {confirming === 'COMPLETED' && collectsPayment && <div className="rounded-xl border border-[#d3e9df] bg-[#f5faf5] p-4" role="group" aria-label="Confirm payment at pickup">
        <p className="font-semibold">Have you received {formatWholeVnd(order.totalAmount)} and handed over this order?</p>
        <p className="mt-1 text-sm text-[#57534e]">Confirming records the payment, deducts the reserved stock and completes the order.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={action} disabled={pending} onClick={() => setConfirming(null)}>Not yet</button>
          <button type="button" className={primary} disabled={pending} onClick={() => void apply('COMPLETED')}>{pending ? 'Confirming…' : 'Confirm payment and complete'}</button>
        </div>
      </div>}
      {confirming === 'CANCELLED' && cancellable && <div className="rounded-xl border border-[#f0d4cf] bg-[#fdf6f5] p-4" role="group" aria-label="Confirm order cancellation">
        <p className="font-semibold">Cancel order #{order.orderId}?</p>
        <p className="mt-1 text-sm text-[#57534e]">The reserved items are released for other customers. This cannot be undone.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={action} disabled={pending} onClick={() => setConfirming(null)}>Keep order</button>
          <button type="button" className={danger} disabled={pending} onClick={() => void apply('CANCELLED')}>{pending ? 'Cancelling…' : 'Cancel order'}</button>
        </div>
      </div>}
      <OrderAmounts order={order} />
      {MANUAL_REFUND_ENABLED && !readOnly && ['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
        && <RefundForm order={order} reload={resource.reload} onRecorded={() => setFeedback({ success: 'Manual refund recorded. No provider refund was sent.' })} />}
    </>}
  </section>;
}

export function StoreOrdersView({ role }: { role: SystemRole }) {
  const [{ page, orderId }, setLocation] = useState(() => storeOrdersLocation(window.location.search));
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
    <header>
      <h1 className="text-2xl font-semibold text-[#191c1b]">Store Orders</h1>
      <p className="mt-1 text-sm text-[#57534e]">Review orders and track fulfillment for your Store.</p>
    </header>
    {orderId
      ? <><a href={storeOrdersPath(page)} onClick={follow} className={action}>Back to Store Orders</a>
        <StoreOrderDetail key={orderId} orderId={orderId} role={role} /></>
      : <StoreOrderList key={page} page={page} follow={follow} />}
  </div>;
}
