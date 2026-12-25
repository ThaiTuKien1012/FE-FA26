import { CustomerAmountRows } from './CustomerAmountRows';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowLeft, ArrowRight, X } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { customerApi, CustomerApiError } from '../customer.api';
import { isQuoteExpired } from '../customerCheckout';
import { formatCustomerMoney as money } from '../customerMoney';
import { customerOrdersPath } from '../customerRoutes';
import type { CheckoutQuote } from '../customer.types';

export function CustomerCheckoutReview({ store, available }: { store: string; available: boolean }) {
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const working = useRef(false);
  const key = useRef('');
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!quote) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(quote.expiresAt) - Date.now()));
    heading.current?.focus();
    return () => window.clearTimeout(timer);
  }, [quote]);

  async function loadQuote() {
    if (working.current) return;
    working.current = true;
    setPending(true);
    setError('');
    try {
      const next = await customerApi.quote(store);
      key.current = crypto.randomUUID();
      setExpired(isQuoteExpired(next.expiresAt));
      setQuote(next);
    } catch (cause) {
      setError(cause instanceof CustomerApiError ? cause.message : 'Could not load the checkout quote.');
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  async function confirm() {
    if (working.current || !quote || quote.totalAmount <= 0) return;
    if (isQuoteExpired(quote.expiresAt) && !uncertain) {
      setExpired(true);
      return;
    }
    working.current = true;
    setPending(true);
    setError('');
    try {
      const order = await customerApi.confirmOrder(store, quote.quoteId, key.current);
      window.location.assign(customerOrdersPath(store, order.orderId));
    } catch (cause) {
      if (cause instanceof CustomerApiError && cause.status === 409 && cause.code === 'CHECKOUT_QUOTE_STALE') {
        setUncertain(false);
        working.current = false;
        await loadQuote();
        setError(previous => previous
          ? `The previous quote changed or expired. ${previous}`
          : 'The previous quote changed or expired. Review and confirm the new quote.');
      } else if (!(cause instanceof CustomerApiError) || cause.status === null || cause.status >= 500) {
        setUncertain(true);
        setError('The order result is unknown. Check My Orders or retry the same confirmation.');
      } else {
        setError(cause.message);
      }
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  return <div className="customer-checkout">
    <button type="button" className="customer-checkout-open" disabled={!available || pending}
      onClick={() => quote ? dialog.current?.showModal() : void loadQuote()}>{pending && !quote ? 'Preparing order…' : 'Checkout'} <ArrowRight size={18} aria-hidden="true" /></button>
    {error && !quote && createPortal(
      <div className="fixed right-4 top-4 z-[1100] flex w-[min(480px,calc(100%-2rem))] items-start gap-2.5 rounded-xl border border-[#E8D0D0] bg-[#F8EEEE] p-3.5 text-sm leading-5 text-[#A63D40] shadow-lg">
        <AlertCircle size={20} aria-hidden="true" className="shrink-0" />
        <p role="alert" className="min-w-0 flex-1">{error}</p>
        <button type="button" aria-label="Dismiss checkout notification" onClick={() => setError('')} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg hover:bg-black/5 focus-visible:outline-2">
          <X size={16} aria-hidden="true" />
        </button>
      </div>,
      document.body
    )}
    <dialog ref={dialog} className="customer-checkout-dialog" aria-labelledby="checkout-heading">
      {quote && <>
        <header className="customer-checkout-heading"><div><span>CHECK YOUR ORDER</span><h2 id="checkout-heading" ref={heading} tabIndex={-1}>Review your order</h2>
          <p>Pay at the store when you collect your order.</p></div>
          <button type="button" aria-label="Close order review" onClick={() => dialog.current?.close()}><X size={22} /></button></header>
        <div className="customer-checkout-body">
          <section aria-label="Items in this order"><h3>Your items <span>{quote.items.reduce((total, item) => total + item.quantity, 0)}</span></h3>
            <ul className="customer-checkout-items">{quote.items.map(item => <li key={item.productId}>
              <div><strong>{item.name}</strong><span>{item.quantity} × {money(item.unitPrice)}</span>{item.discountAmount > 0 && <span>Discount −{money(item.discountAmount)}</span>}</div><strong>{money(item.lineTotal)}</strong>
            </li>)}</ul></section>
          <section className="customer-checkout-totals" aria-label="Order total">
            <CustomerAmountRows subtotal={quote.totalAmount} savings={quote.savings} />
            <div className="customer-checkout-grand-total"><span>Pay at pickup</span><strong>{money(quote.totalAmount)}</strong></div>
          </section>
          <p className="customer-checkout-expiry">Confirm by <time dateTime={quote.expiresAt}>{formatDateTime(quote.expiresAt, 'Asia/Ho_Chi_Minh')} ICT</time>.</p>
          {expired && !uncertain && <p role="status" className="customer-checkout-error">This price has expired. Refresh it to continue.</p>}
          {quote.totalAmount <= 0 && <p role="status" className="customer-checkout-error">An order must have a payable total.</p>}
          {error && <p role="alert" className="customer-checkout-error">{error}</p>}
          {uncertain && <a className="customer-checkout-orders-link" href={customerOrdersPath(store)}>Check My Orders</a>}
        </div>
        <footer className="customer-checkout-actions"><button type="button" onClick={() => dialog.current?.close()}><ArrowLeft size={17} />Back to cart</button>
          {expired && !uncertain ? <button type="button" className="customer-checkout-confirm" onClick={() => void loadQuote()}
            disabled={pending || !available}>Refresh price</button> :
            <button type="button" className="customer-checkout-confirm" onClick={() => void confirm()}
              disabled={pending || quote.totalAmount <= 0}>{pending ? 'Placing order…' : uncertain ? 'Retry placing order' : 'Place order'} <ArrowRight size={17} /></button>}</footer>
      </>}
    </dialog>
  </div>;
}
