import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import { useEffect, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { customerApi, CustomerApiError } from '../customer.api';
import { canCancelOrder, statusText, transferState, type TransferState } from '../customerCheckout';
import { useCustomerMoney } from '../customerMoney';
import type { OrderDetail, PaymentView } from '../customer.types';

const refreshClass = 'inline-flex min-h-11 items-center rounded-lg border border-[#d3e9df] px-3 text-sm font-semibold text-[#06494d] disabled:opacity-50';
const statusCopy: Record<Exclude<TransferState, 'waiting'>, PlainKey> = {
  paid: 'pay.paid',
  review: 'pay.review',
  closed: 'pay.closed',
  expired: 'pay.expired',
  unavailable: 'pay.unavailable',
};

function TransferQr({ url, download }: { url: string; download: (url: string) => Promise<void> }) {
  const t = useTranslate();
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (status === 'failed') return <p role="status">{t('pay.manual')}</p>;
  return <div className="customer-transfer-qr">
    <img src={url} referrerPolicy="no-referrer" alt={t('pay.qr')} width={200} height={200}
      onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} />
    {status === 'ready' && <button type="button" className={refreshClass} onClick={() => void download(url)}>
      <Download size={16} aria-hidden="true" />{t('pay.downloadQr')}
    </button>}
  </div>;
}

export function CustomerTransferPayment({ store, order, onOrderChanged, onPaymentChanged }: {
  store: string;
  order: OrderDetail;
  onOrderChanged: () => void;
  onPaymentChanged: (payment: PaymentView | null) => void;
}) {
  const t = useTranslate();
  const money = useCustomerMoney();
  const { orderId, expiresAt, paymentStatus, fulfillmentStatus } = order;
  const [fromNotification] = useState(() => typeof window !== 'undefined' && Boolean(window.history.state?.fromNotification));
  const [payment, setPayment] = useState<PaymentView | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<PlainKey | null>(null);
  const [copied, setCopied] = useState<PlainKey | null>(null);
  const [now, setNow] = useState(Date.now);
  const key = useRef('');
  const state = transferState(payment, order, now);
  const deadline = Date.parse(payment?.expiresAt ?? expiresAt);
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));

  useEffect(() => {
    if (state !== 'waiting') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [state]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    const snapshot = { paymentStatus, fulfillmentStatus, expiresAt };

    async function read(initial = false) {
      setBusy(true);
      setError(null);
      try {
        let result = await customerApi.payment(store, orderId, signal);
        if (signal.aborted) return;
        if (fromNotification && result.orderId !== orderId) throw new CustomerApiError(502);
        // A notification opens an existing order for inspection only, including on retry.
        if (initial && !fromNotification && !result.attemptStatus && result.paymentStatus === 'UNPAID'
          && (result.fulfillmentStatus ?? fulfillmentStatus) === 'PENDING_PAYMENT' && canCancelOrder(snapshot)) {
          key.current ||= crypto.randomUUID();
          result = await customerApi.createPaymentAttempt(store, orderId, key.current, signal);
        }
        if (signal.aborted) return;
        setPayment(result);
        onPaymentChanged(result);
        setNow(Date.now());
        const current = transferState(result, snapshot);
        if (current === 'waiting') {
          const remaining = Date.parse(result.expiresAt ?? expiresAt) - Date.now();
          timer = window.setTimeout(() => void read(), Math.min(4000, Math.max(0, remaining)));
        } else if (current === 'expired' || result.paymentStatus !== paymentStatus
          || (result.fulfillmentStatus && result.fulfillmentStatus !== fulfillmentStatus)) {
          onOrderChanged();
        }
      } catch (cause) {
        if (signal.aborted) return;
        setPayment(null);
        onPaymentChanged(null);
        setError(cause instanceof CustomerApiError && cause.code === 'SEPAY_DISABLED'
          ? 'pay.disabled'
          : 'pay.unverified');
        if (cause instanceof CustomerApiError && cause.status === 409) onOrderChanged();
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }

    void read(true);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [store, orderId, expiresAt, paymentStatus, fulfillmentStatus, version, onOrderChanged, onPaymentChanged, fromNotification]);

  async function copy(text: string, done: PlainKey) {
    try { await navigator.clipboard.writeText(text); setCopied(done); }
    catch { setCopied('pay.copyFailed'); }
  }

  async function downloadQr(url: string) {
    try {
      const response = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (!response.ok) throw new Error('QR picture unavailable');
      const picture = await response.blob();
      if (!picture.type.startsWith('image/')) throw new Error('Not a picture');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(picture);
      link.download = `order-${orderId}-qr.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setCopied('pay.qrSaved');
    } catch { setCopied('pay.qrFailed'); }
  }

  const show = state === 'waiting' && payment && !error
    && (!fromNotification || canCancelOrder(order, now));
  const amount = payment?.amount == null ? '' : String(payment.amount);
  const copyButton = (label: PlainKey, done: PlainKey, value: string) => <button type="button" className="customer-transfer-copy"
    aria-label={t(label)} onClick={() => void copy(value, done)}><Copy size={17} aria-hidden="true" /></button>;
  const qrUrl = payment?.qrUrl?.startsWith('https://') ? payment.qrUrl : null;

  return <section className={`customer-transfer${show ? ' is-waiting' : ''}`} aria-label={t('pay.section')}>
    <div className="customer-transfer-head">
      {show ? <p className="customer-transfer-status">{t('pay.waiting')} · <strong>{t('pay.remaining', { time: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` })}</strong>
        {payment.expiresAt && <> · {t('pay.until', { time: t('common.vietnamTime', { time: formatDateTime(payment.expiresAt, 'Asia/Ho_Chi_Minh') }) })}</>}</p>
        : <h3 className="font-semibold">{t('method.SEPAY_TRANSFER')}</h3>}
      <button className={refreshClass} type="button" disabled={busy} onClick={() => {
        setNow(Date.now()); setVersion(value => value + 1); onOrderChanged();
      }}>{t('pay.refresh')}</button>
    </div>
    {payment && !show && <p className="text-sm">{t('pay.paymentIs', { status: statusText(t, payment.paymentStatus) })}
      {payment.attemptStatus && ` · ${t('pay.attemptIs', { status: statusText(t, payment.attemptStatus) })}`}
      {payment.fulfillmentStatus && ` · ${t('pay.orderIs', { status: statusText(t, payment.fulfillmentStatus) })}`}</p>}
    {error && <p role="alert" className="text-sm">{t(error)}</p>}
    {busy && !payment && !error && <p role="status" className="text-sm">{t('pay.checking')}</p>}
    {state !== 'waiting' && state !== 'unavailable' && <p role="status" className="text-sm">{t(statusCopy[state])}</p>}
    {state === 'unavailable' && !busy && !error && <p role="status" className="text-sm">{t(statusCopy.unavailable)}</p>}
    {show && <>
      <div className="customer-transfer-instructions">
        {qrUrl && <TransferQr key={qrUrl} url={qrUrl} download={downloadQr} />}
        <dl className="customer-transfer-key">
          <div><dt>{t('pay.exactAmount')}</dt><dd>{money(payment.amount)}{copyButton('pay.copyAmount', 'pay.amountCopied', amount)}</dd></div>
          <div><dt>{t('pay.content')}</dt><dd>{payment.transferDescription}{copyButton('pay.copyContent', 'pay.contentCopied', payment.transferDescription!)}</dd></div>
          {payment.transferReference !== payment.transferDescription
            && <div><dt>{t('pay.reference')}</dt><dd>{payment.transferReference}</dd></div>}
        </dl>
        <div className="customer-transfer-bank">
          <h3>{t('method.SEPAY_TRANSFER')}</h3>
          <dl>
            <div><dt>{t('pay.bank')}</dt><dd>{payment.bankCode}</dd></div>
            {payment.accountName && <div><dt>{t('pay.holder')}</dt><dd>{payment.accountName}</dd></div>}
            <div><dt>{t('pay.accountNumber')}</dt><dd>{payment.accountNumber}{copyButton('pay.copyAccount', 'pay.accountCopied', payment.accountNumber!)}</dd></div>
          </dl>
        </div>
      </div>
      {copied && <p role="status" className="text-sm">{t(copied)}</p>}
    </>}
  </section>;
}
