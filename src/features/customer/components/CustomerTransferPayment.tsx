import { useEffect, useRef, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { customerApi, CustomerApiError } from '../customer.api';
import { canCancelOrder, transferState, type TransferState } from '../customerCheckout';
import { formatCustomerMoney as money } from '../customerMoney';
import type { OrderDetail, PaymentView } from '../customer.types';

const refreshClass = 'inline-flex min-h-11 items-center rounded-lg border border-[#d3e9df] px-3 text-sm font-semibold text-[#06494d] disabled:opacity-50';
const statusCopy: Record<Exclude<TransferState, 'waiting'>, string> = {
  paid: 'Payment confirmed.',
  review: 'Your transfer needs review. Contact the store before sending any more money.',
  closed: 'This order is no longer accepting transfers.',
  expired: 'The transfer deadline has passed. Check the latest order status before taking another action.',
  unavailable: 'Bank transfer instructions are unavailable. Check again or contact the store.',
};
const label = (status: string) => status.toLowerCase().replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());

function TransferQr({ url, download }: { url: string; download: (url: string) => Promise<void> }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  if (status === 'failed') return <p role="status">Transfer manually using the details below.</p>;
  return <div className="customer-transfer-qr">
    <img src={url} referrerPolicy="no-referrer" alt="SePay bank transfer QR code" width={200} height={200}
      onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} />
    {status === 'ready' && <button type="button" className={refreshClass} onClick={() => void download(url)}>
      <Download size={16} aria-hidden="true" />Download QR
    </button>}
  </div>;
}

export function CustomerTransferPayment({ store, order, onOrderChanged, onPaymentChanged }: {
  store: string;
  order: OrderDetail;
  onOrderChanged: () => void;
  onPaymentChanged: (payment: PaymentView | null) => void;
}) {
  const { orderId, expiresAt, paymentStatus, fulfillmentStatus } = order;
  const [payment, setPayment] = useState<PaymentView | null>(null);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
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
      setError('');
      try {
        let result = await customerApi.payment(store, orderId, signal);
        if (signal.aborted) return;
        if (initial && !result.attemptStatus && result.paymentStatus === 'UNPAID'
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
          ? 'Bank transfer is unavailable for this order. Contact the store if you already transferred.'
          : 'Payment could not be verified. Check again before sending any money.');
        if (cause instanceof CustomerApiError && cause.status === 409) onOrderChanged();
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }

    void read(true);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [store, orderId, expiresAt, paymentStatus, fulfillmentStatus, version, onOrderChanged, onPaymentChanged]);

  async function copy(text: string, field: string) {
    try { await navigator.clipboard.writeText(text); setCopied(`${field} copied.`); }
    catch { setCopied('Could not copy. Select and copy the displayed value.'); }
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
      setCopied('QR picture downloaded.');
    } catch { setCopied('Could not download the QR picture. Take a screenshot instead.'); }
  }

  const show = state === 'waiting' && payment && !error;
  const amount = payment?.amount == null ? '' : String(payment.amount);
  const copyButton = (field: string, value: string) => <button type="button" className="customer-transfer-copy"
    aria-label={`Copy ${field.toLowerCase()}`} onClick={() => void copy(value, field)}><Copy size={17} aria-hidden="true" /></button>;
  const qrUrl = payment?.qrUrl?.startsWith('https://') ? payment.qrUrl : null;

  return <section className={`customer-transfer${show ? ' is-waiting' : ''}`} aria-label="Bank transfer">
    <div className="customer-transfer-head">
      {show ? <p className="customer-transfer-status">Waiting for payment · <strong>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} remaining</strong>
        {payment.expiresAt && <> · Until {formatDateTime(payment.expiresAt, 'Asia/Ho_Chi_Minh')} ICT</>}</p>
        : <h3 className="font-semibold">Bank transfer via SePay</h3>}
      <button className={refreshClass} type="button" disabled={busy} onClick={() => {
        setNow(Date.now()); setVersion(value => value + 1); onOrderChanged();
      }}>Refresh status</button>
    </div>
    {payment && !show && <p className="text-sm">Payment: {label(payment.paymentStatus)}
      {payment.attemptStatus && ` · Attempt: ${label(payment.attemptStatus)}`}
      {payment.fulfillmentStatus && ` · Order: ${label(payment.fulfillmentStatus)}`}</p>}
    {error && <p role="alert" className="text-sm">{error}</p>}
    {busy && !payment && !error && <p role="status" className="text-sm">Checking payment status…</p>}
    {state !== 'waiting' && state !== 'unavailable' && <p role="status" className="text-sm">{statusCopy[state]}</p>}
    {state === 'unavailable' && !busy && !error && <p role="status" className="text-sm">{statusCopy.unavailable}</p>}
    {show && <>
      <div className="customer-transfer-instructions">
        {qrUrl && <TransferQr key={qrUrl} url={qrUrl} download={downloadQr} />}
        <dl className="customer-transfer-key">
          <div><dt>Exact amount</dt><dd>{money(payment.amount)}{copyButton('Amount', amount)}</dd></div>
          <div><dt>Transfer content</dt><dd>{payment.transferDescription}{copyButton('Transfer content', payment.transferDescription!)}</dd></div>
          {payment.transferReference !== payment.transferDescription
            && <div><dt>Transfer reference</dt><dd>{payment.transferReference}</dd></div>}
        </dl>
        <div className="customer-transfer-bank">
          <h3>Bank transfer via SePay</h3>
          <dl>
            <div><dt>Bank</dt><dd>{payment.bankCode}</dd></div>
            {payment.accountName && <div><dt>Account holder</dt><dd>{payment.accountName}</dd></div>}
            <div><dt>Account number</dt><dd>{payment.accountNumber}{copyButton('Account number', payment.accountNumber!)}</dd></div>
          </dl>
        </div>
      </div>
      {copied && <p role="status" className="text-sm">{copied}</p>}
    </>}
  </section>;
}
