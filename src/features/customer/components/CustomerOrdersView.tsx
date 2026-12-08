import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Package, Store } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { customerApi, CustomerApiError, isStoreSlug } from '../customer.api';
import { canCancelOrder } from '../customerCheckout';
import { formatCustomerMoney as money } from '../customerMoney';
import { customerOrderId, customerOrdersPath } from '../customerRoutes';
import type { OrderDetail, OrderSummary } from '../customer.types';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { containerClass } from './CustomerCommerce';
import { CustomerHeader } from './CustomerHeader';
import { StoreMessage, type CustomerNavigation } from './CustomerStorefrontView';

const pageSize = 20;
const panel = 'rounded-2xl border border-[#e2ebe5] bg-white p-5 sm:p-6';
const link = 'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d3e9df] px-4 text-sm font-semibold text-[#086c64] hover:bg-[#edf7f1] focus-visible:outline-2 focus-visible:outline-offset-2';
const muted = 'text-sm text-[#52695c]';

function statusLabel(status: string) {
  return status.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
}

function OrderStatuses({ order }: { order: OrderSummary }) {
  const pickup = order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID';
  return <>
    <div><dt className={muted}>Order status</dt><dd className="font-semibold">{pickup ? 'Awaiting pickup' : statusLabel(order.fulfillmentStatus)}</dd></div>
    <div><dt className={muted}>Payment</dt><dd className="font-semibold">{pickup ? 'Pay at pickup' : statusLabel(order.paymentStatus)}</dd></div>
  </>;
}

export function CustomerOrdersView({ storeSlug, resumedOrderId, ...navigation }: CustomerNavigation & {
  storeSlug: string | null; resumedOrderId?: string | null;
}) {
  const query = new URLSearchParams(window.location.search);
  const rawId = query.get('order') ?? resumedOrderId ?? null;
  const orderId = customerOrderId(rawId);
  const rawPage = Number(query.get('page') ?? 0);
  const page = Number.isInteger(rawPage) && rawPage >= 0 && rawPage < Math.floor(2147483647 / pageSize) ? rawPage : 0;
  const customer = navigation.user?.role === 'End-Customer';
  const store = isStoreSlug(storeSlug) ? storeSlug : null;
  const stores = useCustomerResource(useCallback(signal => customer ? customerApi.stores(signal) : Promise.resolve([]), [customer]));
  const order = useCustomerResource(useCallback(signal => customer && store && orderId
    ? customerApi.order(store, orderId, signal) : Promise.resolve(undefined), [customer, store, orderId]));
  const history = useCustomerResource(useCallback(async signal => {
    if (!customer || !store || rawId !== null) return undefined;
    const rows = await customerApi.orders(store, page, pageSize, signal);
    const hasNext = rows.length === pageSize && (await customerApi.orders(store, page + 1, pageSize, signal)).length > 0;
    return { rows, hasNext };
  }, [customer, store, rawId, page]));
  const availableStores = stores.data ?? [];
  const hasCurrentStore = availableStores.some(item => item.storeSlug === store);

  return <div className="customer-shopping bg-[#f7f9f7]" lang="en">
    <div className="bg-white"><CustomerHeader {...navigation} query="" savedCount={0} savedOnly={false}
      cartCount={null} openCart={navigation.onCart} showSignInLabel /></div>
    <main className={`${containerClass} py-8 pb-16`}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          {rawId !== null && <a className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#086c64]"
            href={customerOrdersPath(store, null, page)}><ArrowLeft size={16} aria-hidden="true" />Back to my orders</a>}
          <h1 className="text-3xl font-semibold tracking-tight">{rawId !== null ? 'Order details' : 'My Orders'}</h1>
        </div>
        {customer && <label className="grid min-w-0 gap-1 text-sm font-semibold text-[#294539]">Store
          <select className="min-h-11 max-w-[min(20rem,80vw)] rounded-xl border border-[#d3e9df] bg-white px-3"
            value={store ?? ''} onChange={event => window.location.assign(customerOrdersPath(event.target.value))}>
            <option value="">Choose a store</option>
            {store && !hasCurrentStore && <option value={store}>{store}</option>}
            {availableStores.map(item => <option key={item.storeSlug} value={item.storeSlug}>{item.name}</option>)}
          </select>
        </label>}
      </div>
      {!customer ? <section className={`${panel} grid justify-items-center gap-4 py-12 text-center`}>
        <Package size={36} className="text-[#088178]" aria-hidden="true" />
        <h2 className="text-xl font-semibold">Sign in to view your orders</h2>
        <button type="button" className={link} onClick={navigation.onLogin}>Sign in</button>
      </section> : !store ? <section className={panel}>
        <h2 className="mb-4 text-lg font-semibold">Choose a store to view your orders</h2>
        {stores.loading && <p role="status">Loading stores…</p>}
        {stores.error && <StoreMessage text="Could not load stores." retry={stores.reload} />}
        {!stores.loading && stores.data?.length === 0 && <p role="status">No stores are open right now.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {availableStores.map(item => <a key={item.storeSlug} className={link} href={customerOrdersPath(item.storeSlug)}>
            <Store size={19} aria-hidden="true" /><span className="min-w-0 break-words">{item.name}</span><ArrowRight size={16} className="ml-auto shrink-0" aria-hidden="true" />
          </a>)}
        </div>
      </section> : rawId !== null ? (
        !orderId ? <StoreMessage text="Order not found." /> : order.loading && !order.data ? <StoreMessage text="Loading order…" />
        : order.error ? <StoreMessage text={order.error.status === 404 ? 'Order not found.' : 'Could not load this order.'}
            retry={order.error.status === 404 ? undefined : order.reload} />
        : order.data && <OrderDetails key={`${store}:${orderId}`} order={order.data} store={store} reload={order.reload} />
      ) : (
        history.loading ? <StoreMessage text="Loading orders…" />
        : history.error ? <StoreMessage text={history.error.status === 404 ? 'Orders are unavailable for this store.' : 'Could not load your orders.'} retry={history.reload} />
        : history.data && <section aria-label="Order history">
          {history.data.rows.length ? <ul className="grid gap-3">
            {history.data.rows.map(row => <li className={`${panel} grid min-w-0 gap-3 lg:grid-cols-[minmax(12rem,1fr)_2fr_auto] lg:items-center`} key={row.orderId}>
              <div><h2 className="break-all text-lg font-semibold">Order #{row.orderId}</h2>
                <time className={muted} dateTime={row.createdAt}>{formatDateTime(row.createdAt, 'Asia/Ho_Chi_Minh')} ICT</time></div>
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <OrderStatuses order={row} />
                <div><dt className={muted}>Order total</dt><dd className="font-semibold">{money(row.totalAmount)}</dd></div>
              </dl>
              <div><a className={link} href={customerOrdersPath(store, row.orderId, page)} aria-label={`View details for order #${row.orderId}`}>View details <ArrowRight size={15} aria-hidden="true" /></a></div>
            </li>)}
          </ul> : <section className={panel}><h2 className="font-semibold">{page > 0 ? 'No orders on this page' : 'No orders yet'}</h2>
            <p className={muted}>{page > 0 ? 'Use Previous to return to your earlier orders.' : 'Orders placed at this store will appear here.'}</p></section>}
          {(page > 0 || history.data.hasNext) && <nav aria-label="Order history pagination" className="mt-5 flex flex-wrap items-center gap-3">
            {page > 0 && <a className={link} href={customerOrdersPath(store, null, page - 1)}>Previous</a>}
            <span className={muted}>Page {page + 1}</span>
            {history.data.hasNext && <a className={link} href={customerOrdersPath(store, null, page + 1)}>Next</a>}
          </nav>}
        </section>
      )}
    </main>
  </div>;
}

function OrderDetails({ order, store, reload }: { order: OrderDetail; store: string; reload: () => void }) {
  const [cancelled, setCancelled] = useState<OrderDetail | null>(null);
  const [expires, setExpires] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [unknown, setUnknown] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef('');
  const working = useRef(false);
  const visibleOrder = cancelled ?? order;
  const eligible = !expires && canCancelOrder(visibleOrder);

  useEffect(() => {
    if (!canCancelOrder(order)) return;
    const timer = window.setTimeout(() => setExpires(true), Math.max(0, Date.parse(order.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [order]);

  async function cancel() {
    if (working.current || (!canCancelOrder(visibleOrder) && !unknown)) return;
    working.current = true;
    setPending(true);
    setFailure('');
    try {
      key.current ||= crypto.randomUUID();
      const updated = await customerApi.cancelOrder(store, order.orderId, key.current);
      setCancelled(updated);
      setUnknown(false);
      dialog.current?.close();
      reload();
    } catch (cause) {
      const uncertain = !(cause instanceof CustomerApiError) || cause.status === null || cause.status >= 500;
      setUnknown(uncertain);
      if (uncertain) {
        setFailure('The cancellation result is unknown. Retry the same cancellation or return to the order.');
      } else {
        dialog.current?.close();
        setFailure(cause.message);
        reload();
      }
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  return <div className="grid gap-4">
    <section className={panel} aria-label="Order summary">
      <h2 className="break-all text-xl font-semibold">Order #{order.orderId}</h2>
      <time className={muted} dateTime={order.createdAt}>{formatDateTime(order.createdAt, 'Asia/Ho_Chi_Minh')} ICT</time>
      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <OrderStatuses order={visibleOrder} />
        <div><dt className={muted}>Order total</dt><dd className="text-lg font-semibold">{money(order.totalAmount)}</dd></div>
      </dl>
      {eligible && <p className="mt-4 rounded-xl bg-[#edf7f1] p-3 text-sm text-[#235748]">Pay at the store when you collect your order. Collect it before {formatDateTime(order.expiresAt, 'Asia/Ho_Chi_Minh')} ICT.</p>}
      {eligible && <button type="button" className={`${link} mt-4`} onClick={() => dialog.current?.showModal()}>Cancel order</button>}
      {cancelled && <p role="status" className="mt-3 text-sm text-[#086c64]">Order cancelled. Reserved stock has been released.</p>}
      {failure && <p role="alert" className="mt-3 text-sm text-[#9b211a]">{failure}</p>}
      <dialog ref={dialog} aria-labelledby="cancel-order-heading"
        onCancel={event => { if (working.current) event.preventDefault(); }}
        onClose={() => { if (unknown) reload(); }}
        className="fixed inset-0 m-auto w-[min(440px,calc(100%_-_32px))] rounded-2xl bg-white p-6 shadow-xl backdrop:bg-[#03272470]">
        <h3 id="cancel-order-heading" className="text-lg font-semibold">Cancel order #{order.orderId}?</h3>
        <p className={`${muted} mt-2`}>This releases the stock reserved for your order.</p>
        {unknown && failure && <p role="alert" className="mt-3 text-sm text-[#9b211a]">{failure}</p>}
        {!eligible && !unknown && <p role="status" className={`${muted} mt-2`}>This order is no longer eligible for cancellation.</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>Keep order</button>
          <button type="button" className="min-h-11 rounded-xl bg-[#086c64] px-4 text-sm font-semibold text-white disabled:opacity-50"
            disabled={pending || (!eligible && !unknown)} onClick={() => void cancel()}>
            {pending ? 'Cancelling…' : unknown ? 'Retry cancellation' : 'Confirm cancellation'}
          </button>
        </div>
      </dialog>
    </section>
    <section className={panel} aria-label="Order items">
      <h2 className="mb-4 text-lg font-semibold">Items</h2>
      <ul className="divide-y divide-[#e2ebe5]">
        {order.items.map((item, index) => <li key={`${item.productId}:${item.unitPrice}:${index}`} className="grid min-w-0 gap-2 py-4 md:grid-cols-[minmax(11rem,1fr)_2fr]">
          <h3 className="min-w-0 break-words font-semibold">{item.name}</h3>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><dt className={muted}>Quantity</dt><dd>{item.quantity}</dd></div>
            <div><dt className={muted}>Unit price</dt><dd>{money(item.unitPrice)}</dd></div>
            <div><dt className={muted}>Discount</dt><dd>{money(item.discountAmount)}</dd></div>
            <div><dt className={muted}>Line total</dt><dd className="font-semibold">{money(item.lineTotal)}</dd></div>
          </dl>
        </li>)}
      </ul>
    </section>
  </div>;
}
