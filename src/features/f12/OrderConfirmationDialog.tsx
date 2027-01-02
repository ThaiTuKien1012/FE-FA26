import { useEffect, useId, useRef } from 'react';
import { AlertTriangle, LoaderCircle, Wallet } from 'lucide-react';
import type { OrderDetail } from '../customer/customer.types';
import { orderMoney } from './orderAmounts.format';

export type ConfirmationAction = 'CANCELLED' | 'COMPLETED';

interface OrderConfirmationDialogProps {
  order: OrderDetail;
  action: ConfirmationAction;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => void;
}

export function OrderConfirmationDialog({
  order, action, pending, error, onClose, onConfirm,
}: OrderConfirmationDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const cancelling = action === 'CANCELLED';
  const Icon = cancelling ? AlertTriangle : Wallet;
  const confirmLabel = cancelling ? 'Cancel order' : 'Payment received · Complete order';
  const busyLabel = cancelling ? 'Cancelling…' : 'Confirming…';

  useEffect(() => {
    const node = dialog.current;
    const trigger = document.activeElement;
    const overflow = document.body.style.overflow;
    node?.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      node?.close();
      document.body.style.overflow = overflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={pending}
      closedby={pending ? 'none' : 'closerequest'}
      className="f12-confirmation"
      onCancel={event => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${cancelling ? 'bg-red-50 text-red-700' : 'bg-[#edf5f0] text-[#356b54]'}`}>
            <Icon size={22} aria-hidden="true" />
          </span>
          <div className="min-w-0 wrap-anywhere">
            <h2 id={titleId} className="text-xl font-semibold tracking-tight">
              {cancelling ? `Cancel order #${order.orderId}?` : 'Confirm payment at pickup'}
            </h2>
            {!cancelling && <p className="text-sm text-[#56625d]">Order #{order.orderId}</p>}
          </div>
        </div>
        {!cancelling && (
          <div className="rounded-xl bg-[#edf5f0] px-4 py-3 text-[#214c39]">
            <p className="text-sm">Amount to collect</p>
            <p className="wrap-anywhere text-2xl font-semibold tabular-nums">{orderMoney(order.totalAmount)}</p>
          </div>
        )}
        <p id={descriptionId} className="text-sm text-[#56625d]">
          {cancelling
            ? 'The reserved items will be released. This action cannot be undone.'
            : 'Confirm you received the payment and handed over the order.'}
        </p>
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      </div>
      <footer className="flex flex-col-reverse gap-2 border-t border-[#e1e2db] p-4 sm:flex-row sm:justify-end">
        <button type="button" autoFocus disabled={pending} className="f12-action" onClick={onClose}>
          {cancelling ? 'Keep order' : 'Not yet'}
        </button>
        <button
          type="button"
          disabled={pending}
          className={`f12-action ${cancelling ? 'f12-action-destructive' : 'f12-action-primary'}`}
          onClick={onConfirm}
        >
          {pending && <LoaderCircle size={16} aria-hidden="true" className="motion-safe:animate-spin" />}
          {pending ? busyLabel : confirmLabel}
        </button>
      </footer>
    </dialog>
  );
}
