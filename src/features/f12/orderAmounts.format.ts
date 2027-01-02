import { formatWholeVnd } from '../../utils/money';

const paymentLabels: Record<string, string> = {
  UNPAID: 'Unpaid',
  PAID: 'Paid',
  REVIEW_REQUIRED: 'Review required',
  PARTIALLY_REFUNDED: 'Partially refunded',
  REFUNDED: 'Refunded',
};

export function paymentStatusLabel(status: string | null | undefined): string {
  if (!status) return '—';
  return paymentLabels[status] ?? status;
}

export function orderMoney(amount: number | null | undefined): string {
  if (amount == null) return '—';
  return formatWholeVnd(amount).replace('₫', 'VND');
}

export function orderDiscount(amount: number | null | undefined): string {
  if (amount == null || amount === 0) return orderMoney(amount);
  return orderMoney(-Math.abs(amount));
}
