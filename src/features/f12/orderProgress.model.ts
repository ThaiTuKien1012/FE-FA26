import type { OrderSummary } from '../customer/customer.types';
import type { StoreOrderStatus } from './storeOrders.model';

export type ProgressInput = Partial<Pick<OrderSummary, 'fulfillmentStatus' | 'paymentMethod' | 'paymentStatus'>>;
type Milestone = Exclude<StoreOrderStatus, 'CANCELLED' | 'EXPIRED'>;
type StepState = 'completed' | 'current' | 'future';

export interface ProgressStep {
  label: string;
  state: StepState;
}

type OrderProgressResult =
  | { kind: 'steps'; steps: ProgressStep[] }
  | { kind: 'status' | 'cancelled' | 'expired'; label: string };

const labels: Record<Milestone, string> = {
  PENDING_PAYMENT: 'Order placed',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  READY: 'Ready',
  COMPLETED: 'Completed',
};

const pickup: readonly Milestone[] = ['PENDING_PAYMENT', 'PREPARING', 'READY', 'COMPLETED'];
const transfer: readonly Milestone[] = ['PENDING_PAYMENT', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED'];

function stepState(index: number, current: number): StepState {
  if (index < current) return 'completed';
  if (index === current) return 'current';
  return 'future';
}

export function orderProgress({ fulfillmentStatus, paymentMethod, paymentStatus }: ProgressInput): OrderProgressResult {
  if (fulfillmentStatus === 'CANCELLED') return { kind: 'cancelled', label: 'Order cancelled' };
  if (fulfillmentStatus === 'EXPIRED') return { kind: 'expired', label: 'Reservation expired' };

  const current = transfer.find(status => status === fulfillmentStatus);
  if (!current) return { kind: 'status', label: 'Progress unavailable' };

  const currentOnly = { kind: 'status', label: labels[current] } as const;
  let milestones: readonly Milestone[];
  if (paymentMethod === 'PAY_AT_PICKUP') {
    milestones = pickup;
  } else if (paymentMethod === 'SEPAY_TRANSFER') {
    // A later fulfillment state alone does not establish that a transfer cleared.
    const settled = paymentStatus === 'PAID' || paymentStatus === 'REFUNDED' || paymentStatus === 'PARTIALLY_REFUNDED';
    if (current !== 'PENDING_PAYMENT' && !settled) return currentOnly;
    milestones = transfer;
  } else {
    return currentOnly;
  }

  const currentIndex = milestones.indexOf(current);
  if (currentIndex === -1) return currentOnly;
  const steps = milestones.map((status, index) => ({
    label: labels[status],
    state: stepState(index, currentIndex),
  }));
  return { kind: 'steps', steps };
}
