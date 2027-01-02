import { Ban, Check, LoaderCircle, Package, PackageCheck, RefreshCw, Wallet } from 'lucide-react';
import type { NextStatus } from './storeOrders.model';

interface OrderActionsProps {
  next: NextStatus | null;
  cancellable: boolean;
  collectsPayment: boolean;
  pending: boolean;
  loading: boolean;
  onAction: (status: NextStatus) => void;
  onRefresh: () => void;
}

const actions = {
  PREPARING: { label: 'Start preparing', icon: Package },
  READY: { label: 'Mark ready', icon: PackageCheck },
  COMPLETED: { label: 'Complete order', icon: Check },
  CANCELLED: { label: 'Cancel order', icon: Ban },
};

export function OrderActions({
  next, cancellable, collectsPayment, pending, loading, onAction, onRefresh,
}: OrderActionsProps) {
  const disabled = pending || loading;
  let action = next ? actions[next] : undefined;
  if (collectsPayment) action = { label: 'Collect payment & complete', icon: Wallet };
  const ActionIcon = pending ? LoaderCircle : action?.icon;

  return (
    <div className="ml-auto flex max-w-full flex-wrap justify-end gap-2">
      {cancellable && (
        <button
          type="button"
          className="f12-action f12-action-cancel"
          disabled={disabled}
          onClick={() => onAction('CANCELLED')}
        >
          <Ban aria-hidden="true" size={16} />
          Cancel order
        </button>
      )}
      {next && action && ActionIcon && (
        <button
          type="button"
          className="f12-action f12-action-primary"
          disabled={disabled}
          aria-busy={pending}
          onClick={() => onAction(next)}
        >
          <ActionIcon aria-hidden="true" size={16} className={pending ? 'motion-safe:animate-spin' : undefined} />
          {pending ? 'Updating order…' : action.label}
        </button>
      )}
      <button
        type="button"
        className="f12-action w-11"
        aria-label="Refresh order"
        title={loading ? 'Refreshing order' : 'Refresh order'}
        aria-busy={loading}
        disabled={disabled}
        onClick={onRefresh}
      >
        <RefreshCw aria-hidden="true" size={16} className={loading ? 'motion-safe:animate-spin' : undefined} />
      </button>
    </div>
  );
}
