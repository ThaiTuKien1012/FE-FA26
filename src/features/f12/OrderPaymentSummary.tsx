import type { OrderDetail, PaymentMethod } from '../customer/customer.types';
import { orderDiscount, orderMoney, paymentStatusLabel } from './orderAmounts.format';

const methods: Record<PaymentMethod, string> = {
  PAY_AT_PICKUP: 'Pay at pickup',
  SEPAY_TRANSFER: 'SePay transfer',
};

interface OrderPaymentSummaryProps {
  order: OrderDetail;
}

export function OrderPaymentSummary({ order }: OrderPaymentSummaryProps) {
  const method = order.paymentMethod && methods[order.paymentMethod];

  return (
    <section className="f12-detail-card">
      <h3 className="mb-4 text-lg font-semibold tracking-tight">Payment Summary</h3>
      <dl className="f12-payment-summary">
        <div>
          <dt>Payment method</dt>
          <dd>{method ?? '—'}</dd>
        </div>
        <div>
          <dt>Payment status</dt>
          <dd>{paymentStatusLabel(order.paymentStatus)}</dd>
        </div>
        <div className="f12-summary-divider">
          <dt>Subtotal</dt>
          <dd>{orderMoney(order.subtotal)}</dd>
        </div>
        <div>
          <dt>Discount (included)</dt>
          <dd>{orderDiscount(order.savings)}</dd>
        </div>
        <div>
          <dt>Paid</dt>
          <dd>{orderMoney(order.paidAmount)}</dd>
        </div>
        <div className="f12-summary-divider f12-summary-total">
          <dt>Total</dt>
          <dd>{orderMoney(order.totalAmount)}</dd>
        </div>
      </dl>
    </section>
  );
}
