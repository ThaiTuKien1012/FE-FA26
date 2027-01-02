import { useTranslate } from '../../../i18n/LanguageProvider';
import { kilometres } from '../delivery';
import type { PlainKey } from '../../../i18n/translate';
import { PickupLocationView } from './PickupLocationView';
import { IndustryIcon, ItemPicture, StoreImage } from './CustomerMedia';
import { customerStyle, progressStates } from '../customerDesign';
import { CustomerSurface } from './CustomerSurface';
import { PickupDetails } from './PickupContactFields';
import { amountsWithDiscount } from '../../../utils/money';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, Check, Package, ShoppingBag } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { customerApi, CustomerApiError, isStoreSlug } from '../customer.api';
import { canCancelOrder, cancellationOf, statusText, transferState } from '../customerCheckout';
import { useCustomerMoney } from '../customerMoney';
import { customerHomePath, customerOrderId, customerOrdersPath } from '../customerRoutes';
import { returnToListIfMissing } from '../../notifications/notificationNavigation';
import type { OrderDetail, OrderSummary, PaymentView } from '../customer.types';
import { useCustomerResource } from '../hooks/useCustomerResource';
import { containerClass } from './CustomerCommerce';
import { CustomerTransferPayment } from './CustomerTransferPayment';
import { CustomerHeader } from './CustomerHeader';
import { useCustomerCart } from '../hooks/useCustomerCart';
import type { CustomerNavigation } from '../customerNavigation';
import '../customer-orders.css';

const pageSize = 20;
const panel = 'rounded-2xl border border-[#e2ebe5] bg-white p-5 sm:p-6';
const link = 'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d3e9df] px-4 text-sm font-semibold text-[#06494d] hover:bg-[#edf7f1] focus-visible:outline-2 focus-visible:outline-offset-2';
const muted = 'text-sm text-[#52695c]';

function OrderStatuses({ order }: { order: OrderSummary }) {
  const t = useTranslate();
  const delivery = order.method === 'DELIVERY';
  const transfer = order.paymentMethod === 'SEPAY_TRANSFER';
  const pickup = !transfer && order.fulfillmentStatus === 'PENDING_PAYMENT' && order.paymentStatus === 'UNPAID';
  return <>
    <div><dt className={muted}>{t('order.status')}</dt><dd className="font-semibold" data-order-status={order.fulfillmentStatus}>{pickup ? t('status.AWAITING_PICKUP') : delivery && order.fulfillmentStatus === 'READY' ? t('notice.ORDER_OUT_FOR_DELIVERY')
      : delivery && order.fulfillmentStatus === 'COMPLETED' ? t('notice.ORDER_DELIVERED') : statusText(t, order.fulfillmentStatus)}</dd></div>
    <div><dt className={muted}>{t('order.payment')}</dt><dd className="font-semibold">{transfer ? `SePay · ${statusText(t, order.paymentStatus)}` : delivery && order.paymentStatus==='UNPAID' && ['PENDING_PAYMENT','PREPARING','READY'].includes(order.fulfillmentStatus) ? t('delivery.pay') : pickup ? t('method.PAY_AT_PICKUP') : statusText(t, order.paymentStatus)}</dd></div>
  </>;
}

type OrderStatus = Pick<OrderSummary, 'version' | 'paymentStatus' | 'fulfillmentStatus'>;

/** Answers can arrive late. A payment answer has no order version, so an equal version may move on but never back to waiting. */
function isNewerStatus(next: OrderStatus, saved?: OrderStatus) {
  if (!saved || BigInt(next.version) > BigInt(saved.version)) return true;
  if (next.version !== saved.version) return false;
  const back = (next.paymentStatus === 'UNPAID' && saved.paymentStatus !== 'UNPAID')
    || (next.fulfillmentStatus === 'PENDING_PAYMENT' && saved.fulfillmentStatus !== 'PENDING_PAYMENT');
  return !back && (next.paymentStatus !== saved.paymentStatus || next.fulfillmentStatus !== saved.fulfillmentStatus);
}

function observeLocation(update: () => void) {
  window.addEventListener('popstate', update);
  return () => window.removeEventListener('popstate', update);
}

/** Set on the history entry that a notification opened. That entry only inspects its order; see CustomerTransferPayment. */
const notificationMark = (): string => window.history.state?.fromNotification ?? '';

/** An order that the customer chooses is an ordinary entry, whatever opened the one before. */
function openOrder(href: string) {
  const { fromNotification: _, ...state } = window.history.state ?? {};
  window.history.pushState(state, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function CustomerOrdersView({ storeSlug, resumedOrderId, ...navigation }: CustomerNavigation & {
  storeSlug: string | null; resumedOrderId?: string | null;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const when = (instant: string) => t('common.vietnamTime', { time: formatDateTime(instant, 'Asia/Ho_Chi_Minh') });
  const search = useSyncExternalStore(observeLocation, () => window.location.search);
  const mark = useSyncExternalStore(observeLocation, notificationMark);
  const query = new URLSearchParams(search);
  const rawId = query.get('order') ?? resumedOrderId ?? null;
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 900px)');
    const update = () => setWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const filter = (['IN_PROGRESS','COMPLETED','CANCELLED'] as const).find(value => query.get('filter') === value) ?? 'ALL';
  const rawPage = Number(query.get('page') ?? 0);
  const page = Number.isInteger(rawPage) && rawPage >= 0 && rawPage < Math.floor(2147483647 / pageSize) ? rawPage : 0;
  const customer = navigation.user?.role === 'End-Customer';
  const store = isStoreSlug(storeSlug) ? storeSlug : null;
  const stores = useCustomerResource(useCallback(signal => customer ? customerApi.stores(signal) : Promise.resolve([]), [customer]));
  const showList = wide || rawId === null;
  const history = useCustomerResource(useCallback(async signal => {
    if (!customer || !store || !showList) return undefined;
    const rows = await customerApi.orders(store, page, pageSize, signal, filter);
    const hasNext = rows.length === pageSize && (await customerApi.orders(store, page + 1, pageSize, signal, filter)).length > 0;
    return { rows, hasNext };
  }, [customer, navigation.user?.id, store, showList, page, filter]));
  const orderId = rawId !== null ? customerOrderId(rawId) : wide ? history.data?.rows[0]?.orderId : null;
  const [placed, setPlaced] = useState(() => {
    try {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      return nav?.type === 'navigate' && sessionStorage.getItem('paspm.placed') === location.pathname + location.search ? orderId : null;
    } catch { return null; }
  });
  useEffect(() => {
    try { sessionStorage.removeItem('paspm.placed'); } catch { /* No browser storage. */ }
    const clear = () => setPlaced(null);
    window.addEventListener('pagehide', clear);
    window.addEventListener('popstate', clear);
    return () => {
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('popstate', clear);
    };
  }, []);
  const order = useCustomerResource(useCallback(signal => customer && store && orderId
    ? customerApi.order(store, orderId, signal) : Promise.resolve(undefined), [customer, navigation.user?.id, store, orderId]));
  useEffect(() => {
    if (order.error) returnToListIfMissing(order.error, customerOrdersPath(store));
  }, [order.error, store]);
  // What a detail showed last, so that its row keeps it when another order is selected.
  // Status fields only, and for one shopper, Store and page.
  const scope = useMemo(() => ({ shopper: navigation.user?.id, store, page }), [navigation.user?.id, store, page]);
  const [updates, setUpdates] = useState(() => ({ scope, rows: new Map<string, OrderStatus>() }));
  if (updates.scope !== scope) setUpdates({ scope, rows: new Map() });
  const remember = useCallback(({ orderId, version, paymentStatus, fulfillmentStatus }: OrderSummary) => {
    setUpdates(current => {
      const next = { version, paymentStatus, fulfillmentStatus };
      if (current.scope !== scope || !isNewerStatus(next, current.rows.get(orderId))) return current;
      return { scope, rows: new Map(current.rows).set(orderId, next) };
    });
  }, [scope]);
  useEffect(() => { if (order.data) remember(order.data); }, [order.data, remember]);

  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(rawId);
  useEffect(() => {
    if (wide && previous.current !== rawId && order.data) {
      heading.current?.focus({ preventScroll: true });
    }
    if (order.data || !wide) previous.current = rawId;
  }, [wide, rawId, order.data]);

  // A new notification says that something changed: read the list again in place, and the order too when it is already open.
  // Going Back to an entry that was seen before reads nothing but its payment.
  const inspected = useRef({ marks: new Set([mark]), orderId });
  const reloadList = history.reload, reloadOrder = order.reload;
  useEffect(() => {
    const { marks, orderId: open } = inspected.current;
    inspected.current.orderId = orderId;
    if (marks.has(mark)) return;
    marks.add(mark);
    if (!mark) return;
    reloadList();
    if (open === orderId) {
      reloadOrder();
      heading.current?.focus({ preventScroll: true });
    }
  }, [mark, orderId, reloadList, reloadOrder]);

  const availableStores = stores.data ?? [];
  const cart = useCustomerCart(store ?? '', navigation.user);
  const hasCurrentStore = availableStores.some(item => item.storeSlug === store);

  const selectedStore = availableStores.find(item => item.storeSlug === store);

  return <CustomerSurface industry={selectedStore?.industry} className="customer-shopping customer-orders">
    <CustomerHeader {...navigation} storeSlug={store} stores={availableStores}
      cartCount={store && customer ? cart.count : null} openCart={navigation.onCart}
      onPickStore={slug => window.location.assign(customerOrdersPath(slug))} />
    <main className={`${containerClass} customer-orders-main`}>
      {showList && <a className="customer-orders-back" href="/customer-home"><ArrowLeft size={17} aria-hidden="true" />{t('common.continueShopping')}</a>}
      {store && !showList && <div className="customer-orders-context">
        <a href={customerOrdersPath(store, null, page, filter)}><ArrowLeft size={17} aria-hidden="true" />{t('order.allOrders')}</a>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <div className="min-w-0">
          <h1 className="customer-orders-title">{t(showList ? 'order.title' : 'order.details')}</h1>
          {selectedStore && <p className="orders-store-name">{selectedStore.name}</p>}
        </div>
        {showList && store && customer && <nav className="mb-3 flex flex-wrap gap-1" aria-label={t('order.status')}>
          {(['ALL','IN_PROGRESS','COMPLETED','CANCELLED'] as const).map(value =>
            <a key={value} className={value === filter ? 'rounded-xl bg-[#06494d] p-3 text-white' : 'rounded-xl p-3 underline'}
              aria-current={value === filter ? 'page' : undefined} href={customerOrdersPath(store, null, 0, value)}>{t(`filter.${value}`)}</a>)}
        </nav>}
      </div>
      {!customer ? <section className={`${panel} grid justify-items-center gap-4 py-12 text-center`}>
        <Package size={36} className="text-[#06494d]" aria-hidden="true" />
        <h2 className="text-xl font-semibold">{t('order.signIn')}</h2>
        <button type="button" className={link} onClick={navigation.onLogin}>{t('common.signIn')}</button>
      </section> : !store ? <section className="customer-orders-stores">
        <div className="customer-orders-section-title"><span className="customer-orders-eyebrow">{t('order.yourStores')}</span><h2>{t('order.whereShop')}</h2><p>{t('order.chooseStore')}</p></div>
        {stores.loading && <p role="status">{t('directory.loading')}</p>}
        {stores.error && <StoreMessage text="order.storesFailed" retry={stores.reload} />}
        {!stores.loading && stores.data?.length === 0 && <p role="status">{t('directory.none')}</p>}
        <div className="customer-orders-store-grid">
          {availableStores.map(item => <a key={item.storeSlug} className="customer-orders-store" href={customerOrdersPath(item.storeSlug)}>
            <span className="customer-orders-store-icon" style={customerStyle(item.industry)}><StoreImage src={item.iconUrl} alt="" className="customer-orders-store-image"
              fallback={<IndustryIcon industry={item.industry} size={23} />} /></span>
            <span className="customer-orders-store-copy"><strong>{item.name}</strong><small>{t('order.viewOrders')}</small></span>
            <ArrowRight size={19} aria-hidden="true" />
          </a>)}
        </div>
      </section> : <div className="orders-workspace">
        {showList && (
        history.loading && !history.data ? <StoreMessage text="order.loadingAll" />
        : history.error ? <StoreMessage text={history.error.status === 404 ? 'order.unavailable' : 'order.failedAll'} retry={history.reload} />
        : history.data && <section className="customer-orders-history" aria-label={t('order.history')}>
          {history.data.rows.length ? <ul className="customer-orders-list">
            {history.data.rows.map(summary => {
              const status = updates.rows.get(summary.orderId);
              const row = status && BigInt(status.version) >= BigInt(summary.version) ? { ...summary, ...status } : summary;
              return <li className="customer-orders-row" key={row.orderId} aria-current={row.orderId === orderId ? 'true' : undefined}>
              <div className="customer-orders-row-id"><h2>{t('order.number', { id: row.orderId })}</h2>
                <time dateTime={row.createdAt}>{when(row.createdAt)}</time></div>
              {row.firstProductName && <div className="col-span-full row-start-4 my-1 flex min-w-0 items-center gap-3 text-sm">
                <ItemPicture src={row.firstImageUrl} />
                <p className="min-w-0 wrap-anywhere">
                  {row.firstProductName} {(row.productCount ?? 0) > 1 && t('order.moreProducts', { amount: (row.productCount ?? 0) - 1 })}
                  <span className="block">{t('order.units', { amount: row.itemCount ?? 0 })}</span>
                </p>
              </div>}
              <strong className="customer-orders-row-total">{money(row.totalAmount)}</strong>
              <dl className="customer-orders-row-status"><OrderStatuses order={row} /></dl>
              <a href={customerOrdersPath(store, row.orderId, page, filter)} onClick={event => {
                if (!wide || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                event.preventDefault();
                if (rawId === String(row.orderId) && !mark) {
                  heading.current?.focus({ preventScroll: true });
                  return;
                }
                setPlaced(null);
                openOrder(event.currentTarget.href);
              }} aria-label={t('order.viewNumber', { id: row.orderId })}>{t('order.view')} <ArrowRight size={17} aria-hidden="true" /></a>
            </li>; })}
          </ul> : <section className="customer-orders-empty"><span><ShoppingBag size={24} strokeWidth={1.6} aria-hidden="true" /></span>
            <h2>{page > 0 ? t('order.noneOnPage') : t('order.noneAt', { store: selectedStore?.name ?? t('common.thisStore') })}</h2>
            {page > 0 ? <a href={customerOrdersPath(store, null, page - 1, filter)}>{t('common.previousPage')}</a>
              : <a href={`/customer-home?store=${encodeURIComponent(store)}`}>{t('order.exploreStore')} <ArrowRight size={17} aria-hidden="true" /></a>}</section>}
          {history.data.rows.length > 0 && (page > 0 || history.data.hasNext) && <nav aria-label={t('order.pages')} className="mt-5 flex flex-wrap items-center gap-3">
            {page > 0 && <a className={link} href={customerOrdersPath(store, null, page - 1, filter)}>{t('common.previous')}</a>}
            <span className={muted}>{t('common.page', { page: page + 1 })}</span>
            {history.data.hasNext && <a className={link} href={customerOrdersPath(store, null, page + 1, filter)}>{t('common.next')}</a>}
          </nav>}
        </section>
        )}
        {(rawId !== null || orderId) && (

        !orderId ? <StoreMessage text="order.notFound" /> : order.loading && !order.data ? <StoreMessage text="order.loading" />
        : order.error ? <StoreMessage text={order.error.status === 404 ? 'order.notFound' : 'order.failed'}
            retry={order.error.status === 404 ? undefined : order.reload} />
        : order.data && <OrderDetails placed={!!placed && placed === orderId && !mark} remember={remember} heading={heading} key={`${store}:${orderId}:${mark}`} order={order.data} store={store} reload={order.reload} />
        )}
      </div>}
    </main>
  </CustomerSurface>;
}

function OrderDetails({ order, store, reload, heading, remember, placed }: { placed: boolean; remember: (order: OrderSummary) => void; heading: React.RefObject<HTMLHeadingElement | null>; order: OrderDetail; store: string; reload: () => void }) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const when = (instant: string) => t('common.vietnamTime', { time: formatDateTime(instant, 'Asia/Ho_Chi_Minh') });
  const delivery = order.method === 'DELIVERY';
  const transfer = order.paymentMethod === 'SEPAY_TRANSFER';
  const payment = useCustomerResource(useCallback(signal => transfer ? Promise.resolve(undefined)
    : customerApi.payment(store, order.orderId, signal), [store, order.orderId, transfer]));
  // Reading the payment is what closes an order past its time, so the order is read again after it.
  const orderAfterPayment = useRef(false);
  useEffect(() => {
    if (payment.loading || !orderAfterPayment.current) return;
    orderAfterPayment.current = false;
    reload();
  }, [payment.loading, reload]);
  const [transferPayment, setTransferPayment] = useState<PaymentView | null>(null);
  const [cancelled, setCancelled] = useState<OrderDetail | null>(null);
  const [expires, setExpires] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<PlainKey | null>(null);
  const [unknown, setUnknown] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef('');
  const working = useRef(false);
  const visibleOrder = cancelled ?? order;
  useEffect(() => {
    // The payment is read more often than the order: show a paid or closed transfer in the list at once.
    if (!transferPayment || cancelled || order.fulfillmentStatus !== 'PENDING_PAYMENT' ||
        order.paymentStatus !== 'UNPAID') return;
    const { paymentStatus, fulfillmentStatus } = transferPayment;
    if (paymentStatus !== order.paymentStatus || (fulfillmentStatus && fulfillmentStatus !== order.fulfillmentStatus)) {
      remember({ ...order, paymentStatus, fulfillmentStatus: fulfillmentStatus ?? order.fulfillmentStatus });
    }
  }, [transferPayment, cancelled, order, remember]);
  const amounts = amountsWithDiscount(order.subtotal ?? order.totalAmount, order.savings);
  const eligible = !expires && canCancelOrder(visibleOrder)
    && (!transferPayment || (transferPayment.paymentStatus === 'UNPAID' && transferPayment.attemptStatus !== 'MANUAL_REVIEW'
      && (!transferPayment.fulfillmentStatus || transferPayment.fulfillmentStatus === 'PENDING_PAYMENT')));

  // Only an unpaid transfer order that is still valid gets the pay-by-QR layout.
  const waiting = transfer && transferState(transferPayment, visibleOrder) === 'waiting';
  const discountRows = amounts && amounts.discount > 0 && <>
    <div><dt className={muted}>{t('common.beforeDiscount')}</dt><dd className="font-semibold">{money(amounts.before)}</dd></div>
    <div><dt className={muted}>{t('common.discount')}</dt><dd className="font-semibold">−{money(amounts.discount)}</dd></div>
  </>;
  const totalRow = <div><dt className={muted}>{t('common.orderTotal')}</dt><dd className="text-lg font-semibold">{money(order.totalAmount)}</dd></div>;

  useEffect(() => {
    if (!canCancelOrder(order)) return;
    const timer = window.setTimeout(() => { setExpires(true); reload(); }, Math.max(0, Date.parse(order.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [order, reload]);

  async function cancel() {
    if (working.current || (!eligible && !unknown)) return;
    working.current = true;
    setPending(true);
    setFailure(null);
    try {
      key.current ||= crypto.randomUUID();
      const updated = await customerApi.cancelOrder(store, order.orderId, key.current);
      remember(updated);
      setCancelled(updated);
      setUnknown(false);
      dialog.current?.close();
      reload();
    } catch (cause) {
      const uncertain = !(cause instanceof CustomerApiError) || cause.status === null || cause.status >= 500;
      setUnknown(uncertain);
      if (uncertain) {
        setFailure('order.cancelUnknown');
      } else {
        dialog.current?.close();
        setFailure(cause.text);
        reload();
      }
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  const steps = ['PENDING_PAYMENT', ...(transfer ? progressStates : progressStates.slice(1))];
  const step = steps.indexOf(visibleOrder.fulfillmentStatus);
  const cancellation = visibleOrder.fulfillmentStatus === 'CANCELLED' ? cancellationOf(order.history) : null;
  const label = (state: string) => delivery && state === 'READY' ? t('notice.ORDER_OUT_FOR_DELIVERY')
    : delivery && state === 'COMPLETED' ? t('notice.ORDER_DELIVERED')
    : state === 'PENDING_PAYMENT' && !transfer ? t('status.AWAITING_PICKUP') : statusText(t, state);
  return <div className="customer-orders-details">
    <section className={`${panel} customer-orders-detail-summary`} aria-label={t('order.summary')}>
      <h2 ref={heading} tabIndex={-1} aria-live="polite" className="break-all text-xl font-semibold">{t('order.number', { id: order.orderId })}</h2>
      <time className={muted} dateTime={order.createdAt}>{when(order.createdAt)}</time>
      {placed && step === 0 && <div role="status" className="mt-3 rounded-xl bg-[#edf7f1] p-4">
        <strong>{t('status.AWAITING_PICKUP')} · {t('order.number', { id: order.orderId })}</strong>
        <p>{t(transfer ? 'method.SEPAY_TRANSFER' : delivery?'delivery.pay':'method.PAY_AT_PICKUP')} · {money(order.totalAmount)}</p>
        {transfer ? <><p>{t('order.holdUntil', { time: when(order.expiresAt) })}</p>
          <p>{t('order.nextTransfer')}</p></> : <p>{t(delivery?'delivery.wait':'order.collectBefore', { time: when(order.expiresAt) })}</p>}
      </div>}
      {['PREPARING','READY'].includes(visibleOrder.fulfillmentStatus) && <p className="mt-3">{t('order.cannotCancel')}</p>}
      {visibleOrder.fulfillmentStatus === 'EXPIRED' && <div className="my-3">
        <p>{t(transfer ? 'order.closedTransfer' : 'order.closedPickup')}</p>
        <a className={link} href={customerHomePath(store)}>{t('order.returnStore')}</a>
      </div>}
      {cancellation && <div className="my-3">
        <strong>{statusText(t, 'CANCELLED')}</strong>
        <p>{t('order.reason', { reason: delivery && cancellation.reason==='NOT_COLLECTED'?t('delivery.missed'):t(`reason.${cancellation.reason}`) })}</p>
        {cancellation.note && <p className="wrap-anywhere">{cancellation.note}</p>}
      </div>}
      {visibleOrder.fulfillmentStatus==='CANCELLED' && visibleOrder.paymentStatus==='PAID' &&
        <p className="my-3 font-semibold">{t('delivery.cancelPaid')}</p>}
      {delivery ? <section className="my-3 grid gap-1 wrap-anywhere">
        <h3 className="font-semibold">{t('delivery.address')}</h3>
        <p>{order.deliveryAddress}</p>
        <p>{t('delivery.fee')} · {kilometres(order.distanceKm,t.language)} · {money(order.shippingFee ?? 0)}</p>
        {order.pickup?.phone && <p>{t('delivery.storePhone')} · <a className="underline" href={'tel:'+order.pickup.phone.replace(/[^+0-9]/g,'')}>{order.pickup.phone}</a></p>}
      </section> : <PickupLocationView pickup={order.pickup} />}
      {step >= 0 && <ol className="order-progress" style={{ gridTemplateColumns: `repeat(${steps.length},minmax(0,1fr))` }} aria-label={t('order.progress')}>
        {steps.map((state, index) => <li key={state} aria-current={index === step ? 'step' : undefined}
          className={index <= step ? 'reached' : undefined}>
          {index <= step && <Check size={14} strokeWidth={3} aria-hidden="true" />}{label(state)}
        </li>)}
      </ol>}
      {!waiting && <dl className="customer-orders-detail-stats">
        <OrderStatuses order={visibleOrder} />
        {discountRows}
        {totalRow}
      </dl>}
      {transfer ? <CustomerTransferPayment store={store} order={visibleOrder} onOrderChanged={reload} onPaymentChanged={setTransferPayment} />
      : <div className="mt-4 rounded-xl border border-[#e2ebe5] p-4" aria-label={t('order.paymentDetails')}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t('order.paymentStatus')}</h3>
          <button type="button" className={link} onClick={() => { orderAfterPayment.current = true; payment.reload(); }}>{t('pay.refresh')}</button></div>
        {payment.loading && <p role="status" className="mt-2 text-sm">{t('order.paymentLoading')}</p>}
        {payment.error && <p role="alert" className="mt-2 text-sm">{t('order.paymentFailed')}</p>}
        {payment.data && <>
          <p className="mt-2 text-sm">{statusText(t, payment.data.paymentStatus)}{payment.data.attemptStatus ? ` · ${t('pay.attemptIs', { status: statusText(t, payment.data.attemptStatus) })}` : ''}</p>
          {(payment.data.paymentStatus === 'REVIEW_REQUIRED' || payment.data.attemptStatus === 'MANUAL_REVIEW')
            && <p className="mt-2 text-sm">{t('order.paymentReview')}</p>}
          {payment.data.bankCode && payment.data.accountNumber && payment.data.amount !== null && payment.data.transferReference
            && <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div><dt>{t('pay.bank')}</dt><dd className="font-medium">{payment.data.bankCode}</dd></div>
              <div><dt>{t('pay.account')}</dt><dd className="font-medium">{payment.data.accountNumber}</dd></div>
              {payment.data.accountName && <div><dt>{t('pay.accountName')}</dt><dd className="font-medium">{payment.data.accountName}</dd></div>}
              <div><dt>{t('pay.exactAmount')}</dt><dd className="font-medium">{money(payment.data.amount)}</dd></div>
              <div><dt>{t('pay.reference')}</dt><dd className="font-medium">{payment.data.transferReference}</dd></div>
              {payment.data.expiresAt && <div><dt>{t('pay.expires')}</dt><dd className="font-medium">{when(payment.data.expiresAt)}</dd></div>}
            </dl>}
        </>}
      </div>}
      {waiting && <dl className="customer-orders-detail-stats">{discountRows}{totalRow}</dl>}
      {transfer && <p className="mt-3 text-sm">{t.rich('order.paidAmount', { amount: <strong>{money(order.paidAmount)}</strong> })}</p>}
      {eligible && !placed && !transfer && <p className="mt-4 rounded-xl bg-[#edf7f1] p-3 text-sm text-[#235748]">{t(delivery?'delivery.wait':'order.collectBefore', { time: when(order.expiresAt) })}</p>}
      {eligible && <button type="button" className={`${link} mt-4`} onClick={() => dialog.current?.showModal()}>{t('order.cancel')}</button>}
      {cancelled && <p role="status" className="mt-3 text-sm text-[#06494d]">{t('order.cancelled')}</p>}
      {failure && <p role="alert" className="mt-3 text-sm text-[#9b211a]">{t(failure)}</p>}
      <dialog ref={dialog} aria-labelledby="cancel-order-heading"
        onCancel={event => { if (working.current) event.preventDefault(); }}
        onClose={() => { if (unknown) reload(); }}
        className="fixed inset-0 m-auto w-[min(440px,calc(100%_-_32px))] rounded-2xl bg-white p-6 shadow-xl backdrop:bg-[#03272470]">
        <h3 id="cancel-order-heading" className="text-lg font-semibold">{t('order.cancelQuestion', { id: order.orderId })}</h3>
        <p className={`${muted} mt-2`}>{t('order.cancelHint')}</p>
        {unknown && failure && <p role="alert" className="mt-3 text-sm text-[#9b211a]">{t(failure)}</p>}
        {!eligible && !unknown && <p role="status" className={`${muted} mt-2`}>{t('error.notCancellable')}</p>}
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className={link} disabled={pending} onClick={() => dialog.current?.close()}>{t('order.keep')}</button>
          <button type="button" className="min-h-11 rounded-xl bg-[#06494d] px-4 text-sm font-semibold text-white disabled:opacity-50"
            disabled={pending || (!eligible && !unknown)} onClick={() => void cancel()}>
            {t(pending ? 'order.cancelling' : unknown ? 'order.retryCancel' : 'order.confirmCancel')}
          </button>
        </div>
      </dialog>
    </section>
    <section className={panel} aria-label={t('common.contactInformation')}>
      <h2 className="mb-4 text-lg font-semibold">{t('common.contactInformation')}</h2>
      <PickupDetails delivery={delivery} contact={order.contact} />
    </section>
    {order.history?.length ? <section className={panel}>
      <h3 className="font-semibold">{t('order.timeline')}</h3>
      <ol>{order.history.map((event, index) => <li key={index} className="my-2 wrap-anywhere">
        <strong>{label(event.status)}</strong> · {t(`actor.${event.actor}`)} · <time dateTime={event.time}>{when(event.time)}</time>
        {event.reason && <p>{t('order.reason', { reason: delivery && event.reason==='NOT_COLLECTED'?t('delivery.missed'):t(`reason.${event.reason}`) })}</p>}
        {event.note?.trim() && <p>{event.note}</p>}
      </li>)}</ol>
    </section> : null}
    <section className={`${panel} customer-orders-detail-items`} aria-label={t('order.itemsSection')}>
      <h2 className="mb-4 text-lg font-semibold">{t('order.items')}</h2>
      <ul className="divide-y divide-[#e2ebe5]">
        {order.items.map((item, index) => <li key={`${item.productId}:${item.unitPrice}:${index}`} className="grid min-w-0 gap-2 py-3 md:grid-cols-[minmax(11rem,1fr)_2fr] md:py-4">
          <div className="flex min-w-0 items-center gap-3"><ItemPicture src={item.imageUrl} />
            <h3 className="min-w-0 break-words font-semibold">{item.name}</h3></div>
          <dl className="customer-orders-item grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div><dt className={muted}>{t('common.quantity')}</dt><dd>{item.quantity}</dd></div>
            <div className="customer-orders-item-price"><dt className={muted}>{t('order.unitPrice')}</dt><dd>{money(item.unitPrice)}</dd></div>
            {item.discountAmount > 0 && <div className="customer-orders-item-discount"><dt className={muted}>{t('common.discount')}</dt><dd>{money(item.discountAmount)}</dd></div>}
            <div className="customer-orders-item-total sm:col-start-4"><dt className={muted}>{t('order.lineTotal')}</dt><dd className="font-semibold">{money(item.lineTotal)}</dd></div>
          </dl>
        </li>)}
      </ul>
    </section>
  </div>;
}

function StoreMessage({ text, retry }: { text: PlainKey; retry?: () => void }) {
  const t = useTranslate();
  return <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e2ebe5] bg-white p-5">
    <p className="text-[#436858]">{t(text)}</p>
    {retry && <button onClick={retry} className="font-semibold text-[#088178] underline">{t('common.tryAgain')}</button>}
  </div>;
}
