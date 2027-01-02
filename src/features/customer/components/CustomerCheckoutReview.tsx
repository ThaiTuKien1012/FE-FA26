import {DeliveryFields} from './DeliveryFields';
import {destination,kilometres,type Address} from '../delivery';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { Text } from '../../../i18n/translate';
import { PickupContactFields, contactErrors, serverContactErrors, type ContactErrors } from './PickupContactFields';
import { CustomerAmountRows } from './CustomerAmountRows';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowLeft, ArrowRight, X } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { customerApi, CustomerApiError } from '../customer.api';
import { isQuoteExpired } from '../customerCheckout';
import { useCustomerMoney } from '../customerMoney';
import { PickupLocationView } from './PickupLocationView';
import { ItemPicture } from './CustomerMedia';
import { customerOrdersPath } from '../customerRoutes';
import type { CheckoutQuote, PaymentMethod, PickupContact } from '../customer.types';
import { useHeld } from '../hooks/useHeld';

const pickup = 'PAY_AT_PICKUP';
const transfer = 'SEPAY_TRANSFER';
const cartFailure = (cause: unknown): cause is CustomerApiError => cause instanceof CustomerApiError
  && ['ZERO_TOTAL_NOT_PAYABLE', 'INSUFFICIENT_SELLABLE_STOCK'].includes(cause.code ?? '');

export function CustomerCheckoutReview({ account, store, available, busy = false, cartVersion, blockerId, onCartChanged }: {
  account: { name: string; email: string }; store: string; available: boolean; busy?: boolean; cartVersion?: string; blockerId?: string; onCartChanged: () => Promise<unknown>;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  // While the cart is being updated the button keeps its look and ignores clicks.
  const openable = useHeld(available, busy);
  const [contact, setContact] = useState<PickupContact>(() => ({
    fullName: account.name, email: account.email, phone: '', note: '',
  }));
  const [errors, setErrors] = useState<ContactErrors>({});
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [delivery,setDelivery] = useState(false);
  const [address,setAddress] = useState<Address>({provinceCode:'',wardCode:'',street:''});
  const [quoted,setQuoted] = useState<Address>();
  const priced = delivery ? quoted === address && quote?.method === 'DELIVERY' : quote?.method !== 'DELIVERY';
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [method, setMethod] = useState<PaymentMethod>(pickup);
  const [explicitMethod, setExplicitMethod] = useState(true);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Text | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const working = useRef(false);
  const submission = useRef<{ quoteId: string; contact: PickupContact; method?: PaymentMethod; key: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!quote) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(quote.expiresAt) - Date.now()));
    heading.current?.focus();
    return () => window.clearTimeout(timer);
  }, [quote]);

  const focusError = useRef(false);
  useEffect(() => {
    if (!pending && focusError.current) {
      focusError.current = false;
      dialog.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [pending, errors]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const element = dialog.current;
    if (!viewport || !element) return;
    const resize = () => {
      element.style.setProperty('--checkout-height', viewport.height + 'px');
      element.style.setProperty('--checkout-top', viewport.offsetTop + 'px');
      element.classList.toggle('checkout-short', viewport.height < 560);
      if (element.open && document.activeElement?.closest('.checkout-contact'))
        document.activeElement.scrollIntoView({ block: 'nearest' });
    };
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
    };
  }, []);

  async function loadQuote() {
    if (working.current) return;
    working.current = true;
    setPending(true);
    setError(null);
    try {
      const target = delivery && quote ? destination(address) : undefined;
      const next = await customerApi.quote(store,target);
      if (next.totalAmount <= 0) throw new CustomerApiError(409, 'ZERO_TOTAL_NOT_PAYABLE');
      const choices = await customerApi.paymentMethods(store).catch(cause => {
        if (cause instanceof CustomerApiError && cause.status === 404) return null;
        throw cause;
      });
      submission.current = null;
      setExplicitMethod(choices !== null);
      setMethods(choices ?? [pickup]);
      setMethod(previous => choices?.includes(previous) ? previous : choices?.includes(pickup) ? pickup : choices?.[0] ?? pickup);
      setExpired(isQuoteExpired(next.expiresAt));
      setQuoted(target ? address : undefined);
      if (!next.deliveryEnabled) setDelivery(false);
      setQuote(next);
    } catch (cause) {
      setError(cause instanceof CustomerApiError ? cause.text : 'checkout.quoteFailed');
      if (cartFailure(cause)) {
        dialog.current?.close();
        setQuote(null);
        await onCartChanged();
      }
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  async function confirm() {
    if (working.current || !quote || !priced || quote.totalAmount <= 0 || !methods.includes(method)) return;
    if (isQuoteExpired(quote.expiresAt) && !uncertain) {
      setExpired(true);
      return;
    }
    const invalid = contactErrors(contact);
    setErrors(invalid);
    if (Object.keys(invalid).length) { focusError.current = true; return; }
    working.current = true;
    setPending(true);
    setError(null);
    try {
      const request = submission.current ?? { contact, quoteId: quote.quoteId, method: explicitMethod ? method : undefined, key: crypto.randomUUID() };
      submission.current = request;
      const order = await customerApi.confirmOrder(store, request.quoteId, request.key, request.contact, request.method);
      const destination = customerOrdersPath(store, order.orderId);
      try { sessionStorage.setItem('paspm.placed', destination); } catch { /* Storage may be disabled. */ }
      window.location.assign(destination);
    } catch (cause) {
      if (cause instanceof CustomerApiError && cause.status === 409 && cause.code === 'CHECKOUT_QUOTE_STALE') {
        setUncertain(false);
        setExpired(true);
        await onCartChanged();
        working.current = false;
        await loadQuote();
        setError(previous => previous
          ? { key: 'checkout.staleAnd', problem: previous }
          : 'checkout.stale');
      } else if (cartFailure(cause)) {
        submission.current = null;
        setUncertain(false);
        dialog.current?.close();
        setQuote(null);
        setError({ key: 'checkout.reviewCart', problem: cause.text });
        await onCartChanged();
      } else if (cause instanceof CustomerApiError && cause.code === 'SEPAY_DISABLED') {
        submission.current = null;
        setUncertain(false);
        setMethods(previous => previous.filter(value => value !== transfer));
        setError({ key: 'checkout.chooseAgain', problem: cause.text });
      } else if (!(cause instanceof CustomerApiError) || cause.status === null || cause.status >= 500) {
        setUncertain(true);
        setError('checkout.unknown');
      } else {
        submission.current = null;
        setUncertain(false);
        if (cause.fieldErrors) {
          focusError.current = true;
          setErrors(serverContactErrors(cause.fieldErrors));
        } else setError(cause.text);
      }
    } finally {
      working.current = false;
      setPending(false);
    }
  }

  return <div className="customer-checkout">
    <button type="button" className="customer-checkout-open" disabled={(!openable && !uncertain) || pending} aria-disabled={busy || undefined}
      aria-describedby={blockerId} onClick={() => {
        if (busy) return;
        if (quote && (uncertain || quote.cartVersion === cartVersion)) dialog.current?.showModal();
        else void loadQuote();
      }}>{t(pending && !quote ? 'checkout.preparing' : 'checkout.open')} <ArrowRight size={18} aria-hidden="true" /></button>
    {error && !quote && createPortal(
      <div className="fixed right-4 top-4 z-[1100] flex w-[min(480px,calc(100%-2rem))] items-start gap-2.5 rounded-xl border border-[#E8D0D0] bg-[#F8EEEE] p-3.5 text-sm leading-5 text-[#A63D40] shadow-lg">
        <AlertCircle size={20} aria-hidden="true" className="shrink-0" />
        <p role="alert" className="min-w-0 flex-1">{t.of(error)}</p>
        <button type="button" aria-label={t('checkout.dismiss')} onClick={() => setError(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-black/5 focus-visible:outline-2">
          <X size={16} aria-hidden="true" />
        </button>
      </div>,
      document.body
    )}
    <dialog ref={dialog} className="customer-checkout-dialog" aria-labelledby="checkout-heading">
      {quote && <>
        <header className="customer-checkout-heading"><div><span>{t('checkout.eyebrow')}</span><h2 id="checkout-heading" ref={heading} tabIndex={-1}>{t('checkout.title')}</h2>
          <p>{t(delivery ? 'delivery.confirm' : method === transfer ? 'checkout.transferHint' : 'checkout.pickupHint')}</p></div>
          <button type="button" aria-label={t('checkout.close')} onClick={() => dialog.current?.close()}><X size={22} /></button></header>
        <div className="customer-checkout-body" tabIndex={0}>
          <div className="checkout-form">
            {quote.deliveryEnabled && <fieldset className="customer-checkout-methods" disabled={pending || uncertain}>
              {[false,true].map(home=><label key={String(home)}>
                <input type="radio" name="fulfillment" checked={delivery===home}
                  onChange={()=>{setDelivery(home);setError(null);submission.current=null;}}/>
                {t(home?'delivery.home':'delivery.pickup')}
              </label>)}
            </fieldset>}
            {delivery ? <DeliveryFields address={address} locked={pending||uncertain}
              change={next=>{if(!working.current && !uncertain){setAddress(next);submission.current=null;}}}/>
              : <PickupLocationView pickup={quote.pickup} />}
            <PickupContactFields delivery={delivery} value={contact} errors={errors} locked={pending || uncertain}
              change={(name, text) => {
                setContact(previous => ({ ...previous, [name]: text }));
                if (errors[name]) setErrors(previous => ({ ...previous, [name]: undefined }));
              }} />
            {methods.includes(transfer) && <fieldset className="customer-checkout-methods">
              <legend>{t('checkout.method')}</legend>
              {methods.map(value => <label key={value}>
                <input type="radio" name="checkout-payment-method" checked={method === value} disabled={pending || uncertain}
                  onChange={() => { submission.current = null; setMethod(value); setError(null); }} />
                {delivery && value===pickup?t('delivery.pay'):t(`method.${value}`)}
              </label>)}
            </fieldset>}
          </div>
          <section aria-label={t('checkout.items')}><h3>{t('checkout.yourItems')} <span>{quote.items.reduce((total, item) => total + item.quantity, 0)}</span></h3>
            <ul className="customer-checkout-items">{quote.items.map(item => <li key={item.productId}>
              <ItemPicture src={item.imageUrl} />
              <div className="flex-1"><strong>{item.name}</strong><span>{item.quantity} × {money(item.unitPrice)}</span>
                {item.discountAmount > 0 && <span>{t('common.discount')} −{money(item.discountAmount)}</span>}</div><strong>{money(item.lineTotal)}</strong>
            </li>)}</ul></section>
        </div>
        <div className="customer-checkout-summary">
          <section className="customer-checkout-totals" aria-label={t('common.orderTotal')}>
            <CustomerAmountRows subtotal={quote.subtotal} savings={quote.savings} />
            {delivery && priced && <>
              <p role="status" className="text-sm wrap-anywhere">{quote.deliveryAddress}</p>
              <div><span>{t('delivery.fee')} · {kilometres(quote.distanceKm,t.language)}</span><strong className="whitespace-nowrap">{money(quote.shippingFee ?? 0)}</strong></div>
            </>}
            {priced && <div className="customer-checkout-grand-total"><span>{t('common.orderTotal')}</span><strong>{money(quote.totalAmount)}</strong></div>}
          </section>
          <p className="customer-checkout-expiry">{t.rich('checkout.confirmBy', { time: <time dateTime={quote.expiresAt}>{t('common.vietnamTime', { time: formatDateTime(quote.expiresAt, 'Asia/Ho_Chi_Minh') })}</time> })}</p>
          {expired && !uncertain && <p role="status" className="customer-checkout-error">{t('checkout.expired')}</p>}
          {error && <p role="alert" className="customer-checkout-error">{t.of(error)}</p>}
          {uncertain && <a className="customer-checkout-orders-link" href={customerOrdersPath(store)}>{t('checkout.checkOrders')}</a>}
        </div>
        <footer className="customer-checkout-actions"><button type="button" onClick={() => dialog.current?.close()}><ArrowLeft size={17} />{t('checkout.back')}</button>
          {!priced && !uncertain ? <button type="button" className="customer-checkout-confirm"
            disabled={pending || (delivery && !destination(address))} onClick={()=>void loadQuote()}>
            {t(delivery?'delivery.calculate':'checkout.refreshPrice')}</button> :
          (expired || !methods.includes(method)) && !uncertain ? <button type="button" className="customer-checkout-confirm" onClick={() => void loadQuote()}
            disabled={pending || !available}>{t(expired ? 'checkout.refreshPrice' : 'checkout.refreshMethods')}</button> :
            <button type="button" className="customer-checkout-confirm" onClick={() => void confirm()}
              disabled={pending || !methods.includes(method) || quote.totalAmount <= 0}>{t(pending ? 'checkout.placing' : uncertain ? 'checkout.retry' : 'checkout.place')} <ArrowRight size={17} /></button>}</footer>
      </>}
    </dialog>
  </div>;
}
