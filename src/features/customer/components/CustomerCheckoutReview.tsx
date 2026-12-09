import { useEffect, useRef, useState } from 'react';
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

  useEffect(() => {
    if (!quote) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(quote.expiresAt) - Date.now()));
    heading.current?.focus();
    return () => window.clearTimeout(timer);
  }, [quote]);

  async function loadQuote() {
    if (working.current) return;
    working.current = true;
    setPending(true);
    setError('');
    setQuote(null);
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

  return <section className="mt-4 grid gap-3 border-t border-[#dfe6d8] pt-4" aria-label="Checkout">
    {!quote ? <button type="button" className="customer-button disabled:opacity-50" disabled={!available || pending}
      onClick={() => void loadQuote()}>{pending ? 'Loading quote…' : 'Checkout'}</button> : <>
      <h2 ref={heading} tabIndex={-1}>Review your order</h2>
      <p>Check your items and total. Pay when you collect your order at the store.</p>
      <ul className="divide-y divide-[#e2ebe5]">
        {quote.items.map(item => <li key={item.productId} className="min-w-0 space-y-1 py-3">
          <h3 className="break-words font-semibold">{item.name}</h3>
          <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-sm">
            <dt>Quantity</dt><dd>{item.quantity}</dd>
            <dt>Standard unit price</dt><dd>{money(item.unitPrice)}</dd>
            <dt>Discount</dt><dd>{money(item.discountAmount)}</dd>
            <dt>Line total</dt><dd>{money(item.lineTotal)}</dd>
          </dl>
        </li>)}
      </ul>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><span>Subtotal</span><strong>{money(quote.subtotal)}</strong></div>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><span>Savings</span><strong>{money(quote.savings)}</strong></div>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><span>Pay at pickup</span><strong>{money(quote.totalAmount)}</strong></div>
      <p>Valid until <time dateTime={quote.expiresAt}>{formatDateTime(quote.expiresAt, 'Asia/Ho_Chi_Minh')} ICT</time>.</p>
      {expired && !uncertain && <p role="status">This quote has expired. Refresh it before confirming.</p>}
      {quote.totalAmount <= 0 && <p role="status">An order must have a payable total.</p>}
      {expired && !uncertain ? <button type="button" className="customer-button" onClick={() => void loadQuote()}
        disabled={pending || !available}>Refresh quote</button> :
        <button type="button" className="customer-button disabled:opacity-50" onClick={() => void confirm()}
          disabled={pending || quote.totalAmount <= 0}>{pending ? 'Placing order…' : uncertain ? 'Retry placing order' : 'Place order'}</button>}
      {uncertain && <a className="font-semibold text-[#086c64]" href={customerOrdersPath(store)}>My Orders</a>}
    </>}
    {error && <p role="alert" className="text-[#9b211a]">{error}</p>}
  </section>;
}
