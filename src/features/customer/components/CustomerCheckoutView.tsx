import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleAlert, CircleCheck, Clock, Landmark, QrCode, Store } from 'lucide-react';
import { isStoreSlug } from '../customer.api';
import { formatCustomerMoney as money } from '../customerMoney';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { CheckoutError, FULFILLMENT_LABELS, PAYMENT_LABELS, checkoutOutcome, checkoutSource, checkoutTotals, formatExactVnd,
  idempotencyKey, isMockSource } from '../checkout/checkout.data';
import type { CheckoutQuote, OrderView, PaymentView } from '../checkout/checkout.types';
import { CustomerHeader } from './CustomerHeader';
import { containerClass } from './CustomerCommerce';
import type { CustomerNavigation } from './CustomerStorefrontView';
import '../customer-shopping.css';
import '../customer-checkout.css';

type Props = CustomerNavigation & { storeSlug: string | null; orderId: string | null; onOrder: (orderId: string) => void };

const time = (value: string) => new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value));

/** Visible on every checkout screen in mock mode so nobody mistakes the fixtures for real data. */
function MockBadge() {
  return <p className="customer-checkout-mock" role="note"><span>Dữ liệu mẫu</span> Đơn hàng và thanh toán trên trang này chỉ là mô phỏng; không có giao dịch thật.</p>;
}

function Totals({ value }: { value: Pick<CheckoutQuote, 'subtotal' | 'savings' | 'totalAmount'> }) {
  const totals = checkoutTotals(value);
  return <dl className="customer-checkout-totals">
    <div><dt>Tạm tính</dt><dd>{money(totals.subtotal)}</dd></div>
    {totals.discount !== null && <div><dt>Giảm giá</dt><dd>−{money(totals.discount)}</dd></div>}
    <div className="is-total"><dt>Tổng thanh toán</dt><dd>{money(totals.total)}</dd></div>
  </dl>;
}

function Lines({ items }: { items: CheckoutQuote['items'] }) {
  return <ul className="customer-checkout-lines">{items.map(item => <li key={item.productId} data-product-id={item.productId}>
    <div><strong>{item.name}</strong><span>{item.quantity} × {money(item.unitPrice)}</span>
      {item.discountAmount > 0 && <span>Giảm {money(item.discountAmount)}</span>}</div>
    <strong>{money(item.lineTotal)}</strong>
  </li>)}</ul>;
}

export function CustomerCheckoutView(props: Props) {
  const { storeSlug, orderId, ...navigation } = props;
  const valid = isStoreSlug(storeSlug);
  const source = checkoutSource();
  const mock = isMockSource(source);
  const customer = navigation.user?.role === 'End-Customer';
  return <div className="customer-shopping customer-checkout bg-[#f7f9f7]" lang="vi">
    <div className="bg-white"><CustomerHeader {...navigation} query="" savedCount={0} savedOnly={false} cartCount={null} openCart={navigation.onCart} showSignInLabel /></div>
    <main className={`${containerClass} py-7 pb-16`}>
      <button onClick={navigation.onCart} className="customer-checkout-back"><ArrowLeft size={16} aria-hidden="true" />Quay lại giỏ hàng</button>
      {mock && <MockBadge />}
      {!valid ? <p role="alert" className="customer-checkout-alert">Không tìm thấy cửa hàng của đơn hàng.</p>
        : !customer ? <section className="customer-checkout-card"><h1>Đăng nhập để thanh toán</h1><p>Chỉ tài khoản khách hàng mới có thể đặt hàng.</p>
          <button className="customer-checkout-primary" onClick={navigation.onLogin}>Đăng nhập</button></section>
        : orderId ? <CheckoutResult key={orderId} slug={storeSlug!} orderId={orderId} source={source} onCart={navigation.onCart} />
        : <CheckoutForm slug={storeSlug!} source={source} user={navigation.user} onOrder={props.onOrder} onCart={navigation.onCart} />}
    </main>
  </div>;
}

function CheckoutForm({ slug, source, user, onOrder, onCart }: {
  slug: string; source: ReturnType<typeof checkoutSource>; user: CustomerNavigation['user']; onOrder: (orderId: string) => void; onCart?: () => void;
}) {
  const cart = useCustomerCart(slug, user);
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoteError, setQuoteError] = useState<CheckoutError | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<CheckoutError | null>(null);
  const [expired, setExpired] = useState(false);
  const loadedVersion = useRef<string | null>(null);

  const requestQuote = useCallback(async () => {
    if (!cart.cart) return;
    setQuote(null); setQuoteError(null); setPlaceError(null); setExpired(false);
    try { setQuote(await source.createQuote(slug, cart.cart)); }
    catch (error) { setQuoteError(error instanceof CheckoutError ? error : new CheckoutError(null)); }
  }, [cart.cart, source, slug]);

  useEffect(() => {
    if (!cart.cart || loadedVersion.current === cart.cart.version) return;
    loadedVersion.current = cart.cart.version;
    void requestQuote();
  }, [cart.cart, requestQuote]);
  useEffect(() => {
    if (!quote) return;
    const wait = new Date(quote.expiresAt).getTime() - Date.now();
    const timer = setTimeout(() => setExpired(true), Math.max(0, wait));
    return () => clearTimeout(timer);
  }, [quote]);

  const place = async () => {
    if (!quote || placing || expired) return;
    setPlacing(true); setPlaceError(null);
    try {
      const order = await source.createOrder(slug, quote.quoteId, idempotencyKey('order:' + quote.quoteId));
      try { await source.createPaymentAttempt(slug, order.orderId, idempotencyKey('attempt:' + order.orderId)); }
      catch { /* the result page shows the order and lets the customer retry the payment instructions */ }
      onOrder(order.orderId);
    } catch (error) {
      setPlaceError(error instanceof CheckoutError ? error : new CheckoutError(null));
    } finally { setPlacing(false); }
  };

  const stale = placeError?.code === 'CHECKOUT_QUOTE_STALE';
  const needsCart = ['INSUFFICIENT_SELLABLE_STOCK', 'CHECKOUT_ITEM_UNAVAILABLE', 'EMPTY_CHECKOUT_CART', 'ZERO_TOTAL_NOT_PAYABLE']
    .includes(placeError?.code ?? quoteError?.code ?? '');
  return <div className="customer-checkout-layout" data-step="checkout">
    <section className="customer-checkout-card" aria-labelledby="checkout-title">
      <h1 id="checkout-title">Thanh toán</h1>
      {!cart.cart && !cart.needsReload && <p role="status">Đang tải giỏ hàng…</p>}
      {cart.needsReload && <p role="alert" className="customer-checkout-alert">{cart.message || 'Chưa tải được giỏ hàng.'} <button onClick={() => void cart.load()}>Tải lại</button></p>}
      {cart.cart && !quote && !quoteError && <p role="status">Đang lấy báo giá…</p>}
      {quoteError && <div role="alert" className="customer-checkout-alert"><p>{quoteError.message}</p>
        {needsCart ? <button onClick={onCart}>Quay lại giỏ hàng</button> : <button onClick={() => void requestQuote()}>Thử lại</button>}</div>}
      {quote && <>
        <h2>Sản phẩm trong đơn</h2>
        <Lines items={quote.items} />
        <h2>Nhận hàng</h2>
        <p className="customer-checkout-note"><Store size={18} aria-hidden="true" /> Nhận tại cửa hàng. Cửa hàng xác nhận khi bạn nhận hàng.</p>
        <h2 id="checkout-payment-title">Phương thức thanh toán</h2>
        <div role="radiogroup" aria-labelledby="checkout-payment-title">
          <label className="customer-checkout-method"><input type="radio" name="payment" checked readOnly /><Landmark size={18} aria-hidden="true" />
            <span><strong>Chuyển khoản ngân hàng</strong><small>Qua SePay. Thông tin chuyển khoản hiển thị sau khi đặt hàng.</small></span></label>
        </div>
      </>}
    </section>
    {quote && <aside className="customer-checkout-summary" aria-label="Tóm tắt đơn hàng">
      <Totals value={quote} />
      <p className="customer-checkout-expiry"><Clock size={16} aria-hidden="true" /> {expired ? 'Báo giá đã hết hạn.' : `Báo giá có hiệu lực đến ${time(quote.expiresAt)}.`}</p>
      {placeError && <div role="alert" className="customer-checkout-alert" data-error={placeError.code ?? placeError.status}><p>{placeError.message}</p>
        {stale ? <button onClick={() => void requestQuote()}>Xem báo giá mới</button> : needsCart ? <button onClick={onCart}>Quay lại giỏ hàng</button> : null}</div>}
      {expired && !placeError ? <button className="customer-checkout-primary" onClick={() => void requestQuote()}>Lấy báo giá mới</button>
        : <button className="customer-checkout-primary" disabled={placing || stale || needsCart} onClick={() => void place()}>
          {placing ? 'Đang đặt hàng…' : `Đặt hàng · ${money(quote.totalAmount)}`}</button>}
      <p className="customer-checkout-small">Bạn chỉ thanh toán sau khi đơn được tạo. Giá theo báo giá của cửa hàng.</p>
    </aside>}
  </div>;
}

function CheckoutResult({ slug, orderId, source, onCart }: { slug: string; orderId: string; source: ReturnType<typeof checkoutSource>; onCart?: () => void }) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [payment, setPayment] = useState<PaymentView | null>(null);
  const [error, setError] = useState<CheckoutError | null>(null);
  const [paymentError, setPaymentError] = useState<CheckoutError | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    try {
      const next = await source.getOrder(slug, orderId);
      // Order and payment are shown together, so a pending order never appears without its transfer details.
      let nextPayment: PaymentView | null = null, nextPaymentError: CheckoutError | null = null;
      try { nextPayment = await source.getPayment(slug, orderId); }
      catch (problem) { nextPaymentError = problem instanceof CheckoutError ? problem : new CheckoutError(null); }
      setOrder(next); setPayment(nextPayment); setPaymentError(nextPaymentError);
    } catch (problem) { setError(problem instanceof CheckoutError ? problem : new CheckoutError(null)); }
  }, [source, slug, orderId]);
  useEffect(() => { void load(); }, [load]);
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); } catch (problem) { setError(problem instanceof CheckoutError ? problem : new CheckoutError(null)); }
    await load(); setBusy(false);
  };

  if (error && !order) return <p role="alert" className="customer-checkout-alert">{error.message} <button onClick={() => void load()}>Thử lại</button></p>;
  if (!order) return <p role="status">Đang tải đơn hàng…</p>;
  const outcome = checkoutOutcome(order);
  const title = { pending: 'Chờ thanh toán', paid: 'Đã thanh toán', review: 'Đang chờ cửa hàng kiểm tra', failed: order.fulfillmentStatus === 'CANCELLED' ? 'Đơn hàng đã huỷ' : 'Thanh toán không thành công' }[outcome];
  const Icon = outcome === 'paid' ? CircleCheck : outcome === 'failed' ? CircleAlert : Clock;
  return <div className="customer-checkout-layout" data-step="result" data-outcome={outcome}>
    <section className="customer-checkout-card" aria-labelledby="result-title">
      <p className={`customer-checkout-state is-${outcome}`}><Icon size={22} aria-hidden="true" /><span id="result-title" role="status">{title}</span></p>
      <p className="customer-checkout-order">Đơn hàng #{order.orderId} · {FULFILLMENT_LABELS[order.fulfillmentStatus]} · {PAYMENT_LABELS[order.paymentStatus]}</p>
      {outcome === 'review' && <p className="customer-checkout-note">Giao dịch của bạn cần cửa hàng kiểm tra. Đơn chưa được xác nhận; vui lòng không chuyển khoản lại.</p>}
      {outcome === 'paid' && <p className="customer-checkout-note">Cửa hàng đã nhận thanh toán. Bạn sẽ nhận hàng tại cửa hàng khi đơn sẵn sàng.</p>}
      {outcome === 'failed' && <p className="customer-checkout-note">{order.fulfillmentStatus === 'EXPIRED' ? 'Đơn hàng đã hết thời gian thanh toán và không được giữ hàng nữa.' : 'Đơn hàng không còn hiệu lực.'} Bạn có thể quay lại giỏ hàng để đặt lại.</p>}
      {outcome === 'pending' && payment && <section className="customer-checkout-transfer" aria-labelledby="transfer-title">
        <h2 id="transfer-title">Thông tin chuyển khoản</h2>
        <dl>
          <div><dt>Ngân hàng</dt><dd>{payment.bankCode}</dd></div>
          <div><dt>Số tài khoản</dt><dd>{payment.accountNumber}</dd></div>
          <div><dt>Chủ tài khoản</dt><dd>{payment.accountName}</dd></div>
          <div><dt>Số tiền</dt><dd><strong>{formatExactVnd(payment.amount)}</strong></dd></div>
          <div><dt>Nội dung chuyển khoản</dt><dd><strong>{payment.transferDescription}</strong></dd></div>
          <div><dt>Mã tham chiếu</dt><dd>{payment.transferReference}</dd></div>
          <div><dt>Hạn thanh toán</dt><dd>{time(payment.expiresAt)}</dd></div>
        </dl>
        {isMockSource(source) && <div className="customer-checkout-qr" role="img" aria-label="Mã QR minh hoạ, không dùng để chuyển khoản"><QrCode size={56} aria-hidden="true" /><span>Mã QR minh hoạ</span><small>Dữ liệu mẫu — không quét để chuyển tiền</small></div>}
        <p className="customer-checkout-small">Chuyển đúng số tiền và nội dung. Trạng thái chỉ đổi khi hệ thống xác nhận giao dịch.</p>
      </section>}
      {outcome === 'pending' && !payment && paymentError && <div role="alert" className="customer-checkout-alert"><p>{paymentError.status === 404 ? 'Chưa có thông tin chuyển khoản cho đơn này.' : paymentError.message}</p>
        <button disabled={busy} onClick={() => void act(() => source.createPaymentAttempt(slug, orderId, idempotencyKey('attempt:' + orderId)))}>Lấy lại thông tin chuyển khoản</button></div>}
      {error && <p role="alert" className="customer-checkout-alert">{error.message}</p>}
      <div className="customer-checkout-actions">
        {(outcome === 'pending' || outcome === 'review') && <button className="customer-checkout-primary" disabled={busy} onClick={() => void act(async () => undefined)}>Kiểm tra trạng thái thanh toán</button>}
        {outcome === 'pending' && order.paymentStatus === 'UNPAID' && <button className="customer-checkout-secondary" disabled={busy}
          onClick={() => void act(() => source.cancelOrder(slug, orderId, idempotencyKey('cancel:' + orderId)))}>Huỷ đơn hàng</button>}
        {(outcome === 'failed' || outcome === 'paid') && <button className="customer-checkout-secondary" onClick={onCart}>Về giỏ hàng</button>}
      </div>
      {isMockSource(source) && outcome === 'pending' && <div className="customer-checkout-simulate" role="group" aria-label="Mô phỏng kết quả thanh toán (dữ liệu mẫu)">
        <span>Mô phỏng (dữ liệu mẫu):</span>
        <button disabled={busy} onClick={() => void act(async () => source.simulate(orderId, 'paid'))}>Thanh toán thành công</button>
        <button disabled={busy} onClick={() => void act(async () => source.simulate(orderId, 'review'))}>Chuyển khoản sai</button>
        <button disabled={busy} onClick={() => void act(async () => source.simulate(orderId, 'expired'))}>Hết hạn thanh toán</button>
      </div>}
    </section>
    <aside className="customer-checkout-summary" aria-label="Tóm tắt đơn hàng">
      <h2>Đơn hàng #{order.orderId}</h2>
      <Lines items={order.items} />
      <Totals value={order} />
    </aside>
  </div>;
}
